import crypto from "crypto";
import { Elysia, t } from "elysia";
import { desc, eq, sql as drizzleSql } from "drizzle-orm";
import { neon } from "@neondatabase/serverless";
import { db, schema } from "@/db";
import {
  requireCapability,
  resolveAuthContext,
  serializeStaffProfile,
  writeAuditLog,
} from "./auth-context";
import { fetchAllBlotterEntries, getNextEntryNumberFromDb } from "./blotter-mapper";
import { uploadBlotterScan } from "./storage";
import { extractBlotterWithNeonAi } from "./ocr";
import { buildMaskedBlotterCsv } from "./csv";
import { computeRepeatRespondents } from "@/lib/fuzzy-match";
import { allowedStatusChanges, can, canViewCase } from "@/lib/permissions";
import { COMPLAINT_CATEGORIES, getZoneCoords, MALAMIG_ZONES } from "@/lib/malamig-zones";
import { addressesNeedReview } from "@/lib/address";
import { validateBlotterDates } from "@/lib/blotter-dates";
import { CORRECTABLE_FIELDS, type CorrectableField } from "@/lib/corrections";
import {
  isInactiveCaseStatus,
  normalizeLegacyCaseStatus,
  type AddressParts,
  type AuditLogEntry,
  type BlotterConfirmation,
  type BlotterEntry,
  type CaseStatus,
  type CaseUpdate,
  type ConfirmationResult,
  type CorrectionRequest,
  type CorrectionRequestType,
  type ReadinessChecklist,
  type StatusHistoryItem,
  type SupplementaryInfoItem,
  type SystemSettings,
  type TriageTrack,
  type UserRole,
  type VerificationStatus,
} from "@/lib/types";

const DEFAULT_SETTINGS: SystemSettings = {
  heatmapEnabled: true,
  ocrEnabled: true,
  readiness: {
    pbApproval: false,
    privacyImpactAssessment: false,
    dpoDesignated: false,
  },
  threshold: { count: 3, days: 30 },
  lastBackupAt: "2026-12-12T02:00:00+08:00",
};

const READINESS_LABELS: Record<keyof ReadinessChecklist, string> = {
  pbApproval: "Punong Barangay approval",
  privacyImpactAssessment: "Privacy Impact Assessment completed",
  dpoDesignated: "Data Protection Officer designated",
};

function redactForBantayBayan(entries: BlotterEntry[]): BlotterEntry[] {
  return entries.map((e) => ({
    ...e,
    complainantName: "[REDACTED]",
    age: null,
    sex: "",
    civilStatus: "",
    complainantAddress: "[REDACTED]",
    complainantContact: "[REDACTED]",
    respondentName: "[REDACTED]",
    respondentAddress: "[REDACTED]",
    respondentContact: "[REDACTED]",
    placeOfIncident: e.locationZone,
    statementOfComplaint: "[REDACTED]",
    scanImageDataUrl: undefined,
    complainantAddressParts: undefined,
    respondentAddressParts: undefined,
    placeOfIncidentParts: undefined,
    // Staff identities (recorder, verifier, and anyone named in per-entry
    // confirmations / requests / notes) are never shown to Bantay Bayan.
    encodedBy: "",
    verifiedBy: undefined,
    updates: [],
    statusHistory: [],
    corrections: [],
    correctionRequests: [],
    confirmations: [],
    supplementaryInfo: [],
  }));
}

async function getSettingsRow(): Promise<SystemSettings> {
  const rows = await db
    .select()
    .from(schema.systemSettings)
    .where(eq(schema.systemSettings.id, "default"))
    .limit(1);

  if (!rows[0]) return DEFAULT_SETTINGS;
  return {
    heatmapEnabled: rows[0].heatmapEnabled,
    ocrEnabled: rows[0].ocrEnabled,
    readiness: rows[0].readiness,
    threshold: rows[0].threshold,
    lastBackupAt: rows[0].lastBackupAt,
  };
}

let schemaEnsuredPromise: Promise<void> | null = null;

/**
 * Ensures the connected Neon branch (including Vercel production branches that
 * differ from local .env.local) has nullable entry_no for Drafts, the 4 paper
 * tables, and migrated 7-status values.
 */
async function ensurePaperSchema(): Promise<void> {
  if (!schemaEnsuredPromise) {
    schemaEnsuredPromise = (async () => {
      try {
        await db.execute(
          drizzleSql`ALTER TABLE blotter_entries ALTER COLUMN entry_no DROP NOT NULL`
        );
        await db.execute(drizzleSql`
          CREATE TABLE IF NOT EXISTS correction_requests (
            id text PRIMARY KEY,
            entry_id text NOT NULL REFERENCES blotter_entries(id) ON DELETE CASCADE,
            request_type text NOT NULL,
            field text,
            field_label text,
            reason text NOT NULL,
            previous_value text NOT NULL,
            proposed_value text NOT NULL,
            requested_by text NOT NULL,
            requested_by_role text NOT NULL,
            request_status text NOT NULL DEFAULT 'Pending',
            reviewed_by text,
            review_notes text,
            requested_at text NOT NULL,
            reviewed_at text
          )
        `);
        await db.execute(drizzleSql`
          CREATE TABLE IF NOT EXISTS blotter_confirmations (
            id text PRIMARY KEY,
            entry_id text NOT NULL REFERENCES blotter_entries(id) ON DELETE CASCADE,
            result text NOT NULL,
            confirmed_by text NOT NULL,
            assisted_by text NOT NULL,
            assisted_by_role text NOT NULL,
            notes text,
            confirmed_at text NOT NULL
          )
        `);
        await db.execute(drizzleSql`
          CREATE TABLE IF NOT EXISTS supplementary_information (
            id text PRIMARY KEY,
            entry_id text NOT NULL REFERENCES blotter_entries(id) ON DELETE CASCADE,
            content text NOT NULL,
            added_by text NOT NULL,
            added_by_role text NOT NULL,
            date_added text NOT NULL
          )
        `);
        await db.execute(drizzleSql`
          CREATE TABLE IF NOT EXISTS record_match (
            id text PRIMARY KEY,
            source_entry_id text REFERENCES blotter_entries(id) ON DELETE SET NULL,
            matched_entry_id text NOT NULL REFERENCES blotter_entries(id) ON DELETE CASCADE,
            person_match text NOT NULL,
            incident_match text NOT NULL,
            verified_by text NOT NULL,
            verified_by_role text NOT NULL,
            verified_at text NOT NULL,
            notes text
          )
        `);
        await db.execute(drizzleSql`
          UPDATE blotter_entries SET status = 'Pending' WHERE status = 'Active'
        `);
        await db.execute(drizzleSql`
          UPDATE blotter_entries SET status = 'Referred', referred_to = COALESCE(NULLIF(trim(referred_to), ''), 'Lupon') WHERE status = 'Under Mediation'
        `);
        await db.execute(drizzleSql`
          UPDATE blotter_entries SET status = 'Referred', referred_to = 'Police' WHERE status = 'Endorsed to PNP'
        `);
        await db.execute(drizzleSql`
          UPDATE blotter_entries SET status = 'Referred', referred_to = COALESCE(NULLIF(trim(referred_to), ''), 'External Referral') WHERE status = 'Referred External'
        `);
        await db.execute(drizzleSql`
          UPDATE blotter_entries SET status = 'Resolved' WHERE status IN ('Settled', 'CFA Issued', 'Closed')
        `);
      } catch (err) {
        schemaEnsuredPromise = null;
        console.error("ensurePaperSchema warning:", err);
      }
    })();
  }
  await schemaEnsuredPromise;
}

export const app = new Elysia({ prefix: "/api" })
  .onError(({ error, set }) => {
    const msg =
      error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message
        : "Unexpected server error";
    if (!set.status || set.status === 200) set.status = 500;
    return { ok: false, error: msg };
  })
  .get("/health", () => ({ ok: true, service: "biis-elysia-api" }))

  // Current authenticated staff profile
  .get("/me", async ({ set }) => {
    const resolved = await resolveAuthContext();
    if (!resolved.ok) {
      set.status = resolved.status;
      return { ok: false, code: resolved.code, error: resolved.message };
    }
    return { ok: true, user: resolved.profile };
  })

  // Record auth lifecycle events (login/logout)
  .post(
    "/auth-events",
    async ({ body }) => {
      if (body.event === "LOGIN_FAILED") {
        await writeAuditLog({
          actor: body.email || "Unknown",
          role: "desk_officer",
          action: "LOGIN_FAILED",
          entityId: "auth",
          details: `Failed sign-in attempt for ${body.email || "unknown account"}.`,
        });
        return { ok: true };
      }

      const resolved = await resolveAuthContext();
      if (!resolved.ok) return { ok: false };

      await writeAuditLog({
        actor: resolved.profile.fullName,
        actorId: resolved.profile.userId,
        role: resolved.profile.role,
        action: body.event,
        entityId: resolved.profile.email,
        details:
          body.event === "LOGIN_SUCCESS"
            ? `${resolved.profile.fullName} (${resolved.profile.role}) signed in.`
            : `${resolved.profile.fullName} (${resolved.profile.role}) signed out.`,
      });
      return { ok: true };
    },
    {
      body: t.Object({
        event: t.Union([
          t.Literal("LOGIN_SUCCESS"),
          t.Literal("LOGIN_FAILED"),
          t.Literal("LOGOUT"),
        ]),
        email: t.Optional(t.String()),
      }),
    }
  )

  // Single-request workspace bootstrap for BiisProvider
  .get("/bootstrap", async ({ set }) => {
    await ensurePaperSchema();
    const resolved = await resolveAuthContext();
    if (!resolved.ok) {
      set.status = resolved.status;
      return { ok: false, code: resolved.code, error: resolved.message };
    }

    const { profile } = resolved;
    const isAdmin = can(profile.role, "admin");

    const [rawEntries, settings, auditRows, staffRows, reqRows] = await Promise.all([
      fetchAllBlotterEntries(profile.role),
      getSettingsRow(),
      isAdmin
        ? db
            .select()
            .from(schema.auditLogs)
            .orderBy(desc(schema.auditLogs.timestamp))
            .limit(500)
        : Promise.resolve([]),
      isAdmin
        ? db
            .select()
            .from(schema.staffProfiles)
            .orderBy(schema.staffProfiles.role, schema.staffProfiles.fullName)
        : Promise.resolve([]),
      can(profile.role, "request_correction")
        ? db
            .select()
            .from(schema.correctionRequests)
            .orderBy(desc(schema.correctionRequests.requestedAt))
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const entryNoById = new Map<string, string>();
    for (const e of rawEntries) entryNoById.set(e.id, e.entryNo);

    const correctionRequests: CorrectionRequest[] = reqRows.map((r) => ({
      id: r.id,
      entryId: r.entryId,
      entryNo: entryNoById.get(r.entryId),
      requestType: r.requestType,
      field: r.field ?? undefined,
      fieldLabel: r.fieldLabel ?? undefined,
      reason: r.reason,
      previousValue: r.previousValue,
      proposedValue: r.proposedValue,
      requestedBy: r.requestedBy,
      requestedByRole: r.requestedByRole,
      requestStatus: r.requestStatus,
      reviewedBy: r.reviewedBy ?? undefined,
      reviewNotes: r.reviewNotes ?? undefined,
      requestedAt: r.requestedAt,
      reviewedAt: r.reviewedAt ?? undefined,
    }));

    const repeatRespondentCount = computeRepeatRespondents(
      rawEntries.filter(
        (e) => e.verificationStatus === "Verified" && !isInactiveCaseStatus(e.status)
      )
    ).length;

    const entries =
      profile.role === "bantay_bayan" ? redactForBantayBayan(rawEntries) : rawEntries;

    const auditLogs: AuditLogEntry[] = auditRows.map((a) => ({
      id: a.id,
      timestamp: a.timestamp,
      actor: a.actor,
      role: a.role,
      action: a.action,
      entityId: a.entityId,
      details: a.details,
    }));

    return {
      ok: true,
      user: profile,
      entries,
      repeatRespondentCount,
      settings,
      auditLogs,
      staff: staffRows.map(serializeStaffProfile),
      correctionRequests,
    };
  })

  // Blotters: list (with optional server-side search, filtering, and pagination)
  .get("/blotters", async ({ query, set }) => {
    const resolved = await resolveAuthContext();
    if (!resolved.ok) {
      set.status = resolved.status;
      return { ok: false, error: resolved.message };
    }
    const raw = await fetchAllBlotterEntries(resolved.profile.role);
    let entries =
      resolved.profile.role === "bantay_bayan" ? redactForBantayBayan(raw) : raw;

    const q = (query.q ?? "").trim().toLowerCase();
    if (query.status && query.status !== "ALL") {
      entries = entries.filter((e) => e.status === query.status);
    }
    if (query.track && query.track !== "ALL") {
      const targetTrack = query.track.toLowerCase();
      entries = entries.filter((e) => {
        const ref = (e.referredTo ?? "").toLowerCase();
        const trk = (e.triageTrack ?? "").toLowerCase();
        if (targetTrack === "police" || targetTrack === "pnp endorsement") {
          return ref === "police" || ref.includes("pnp") || trk === "police" || trk === "pnp endorsement";
        }
        return ref === targetTrack || trk === targetTrack;
      });
    }
    if (query.zone && query.zone !== "ALL") {
      entries = entries.filter((e) => e.locationZone === query.zone);
    }
    if (query.jurisdiction === "IN") {
      entries = entries.filter((e) => e.withinJurisdiction);
    } else if (query.jurisdiction === "OUT") {
      entries = entries.filter((e) => !e.withinJurisdiction);
    }
    if (q) {
      entries = entries.filter(
        (e) =>
          e.entryNo.toLowerCase().includes(q) ||
          e.logbookRef.toLowerCase().includes(q) ||
          e.complainantName.toLowerCase().includes(q) ||
          e.respondentName.toLowerCase().includes(q) ||
          e.natureOfComplaint.toLowerCase().includes(q) ||
          e.placeOfIncident.toLowerCase().includes(q) ||
          e.statementOfComplaint.toLowerCase().includes(q) ||
          e.dateFiled.includes(q)
      );
    }

    const total = entries.length;
    if (query.page || query.pageSize) {
      const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
      const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize ?? "25", 10) || 25));
      const start = (page - 1) * pageSize;
      entries = entries.slice(start, start + pageSize);
      return { ok: true, entries, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
    }

    return { ok: true, entries, total };
  })

  // Neon Object Storage: upload scanned blotter image to private `blotter-scans` bucket
  .post(
    "/uploads/scan",
    async ({ body, set }) => {
      const authz = await requireCapability("encode", "POST /api/uploads/scan");
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }

      const match = body.imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) {
        set.status = 400;
        return { ok: false, error: "Invalid image data URL. Upload a PNG, JPG, or WEBP image." };
      }
      const contentType = match[1];
      const buffer = Buffer.from(match[2], "base64");
      if (buffer.byteLength > 8 * 1024 * 1024) {
        set.status = 413;
        return { ok: false, error: "Scan image exceeds the 8 MB limit." };
      }

      try {
        const uploaded = await uploadBlotterScan({
          buffer,
          contentType,
          originalName: body.filename || "blotter-scan.jpg",
        });
        return { ok: true, key: uploaded.key, presignedUrl: uploaded.presignedUrl };
      } catch (err) {
        set.status = 500;
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Failed to upload scan to Neon Object Storage.",
        };
      }
    },
    {
      body: t.Object({
        imageDataUrl: t.String(),
        filename: t.Optional(t.String()),
      }),
    }
  )

  // Neon AI Gateway: vision OCR extraction for scanned blotter forms
  .post(
    "/ocr/extract",
    async ({ body, set }) => {
      const authz = await requireCapability("encode", "POST /api/ocr/extract");
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }

      const result = await extractBlotterWithNeonAi({ imageDataUrl: body.imageDataUrl });
      if (!result.ok) {
        set.status = result.code === "NO_CREDITS" ? 402 : 422;
        return result;
      }

      await writeAuditLog({
        actor: authz.profile.fullName,
        actorId: authz.profile.userId,
        role: authz.profile.role,
        action: "OCR_EXTRACT",
        entityId: "ocr_assist",
        details: `Ran Neon AI Gateway vision extraction (${result.model}) on uploaded blotter scan.`,
      });

      return result;
    },
    {
      body: t.Object({
        imageDataUrl: t.String(),
      }),
    }
  )

  // Captain-only server-side masked CSV export
  .get("/export/csv", async ({ query, set }) => {
    const authz = await requireCapability("export", "GET /api/export/csv");
    if (!authz.ok) {
      set.status = authz.status;
      return { ok: false, error: authz.error };
    }
    const { profile } = authz;

    let entries = await fetchAllBlotterEntries(profile.role);
    const q = (query.q ?? "").trim().toLowerCase();
    if (query.verifiedOnly === "true") {
      entries = entries.filter((e) => e.verificationStatus === "Verified");
    }
    if (query.month && query.month !== "ALL") {
      entries = entries.filter((e) => e.dateFiled.startsWith(query.month!));
    }
    if (query.status && query.status !== "ALL") {
      entries = entries.filter((e) => e.status === query.status);
    }
    if (query.track && query.track !== "ALL") {
      const targetTrack = query.track.toLowerCase();
      entries = entries.filter((e) => {
        const ref = (e.referredTo ?? "").toLowerCase();
        const trk = (e.triageTrack ?? "").toLowerCase();
        if (targetTrack === "police" || targetTrack === "pnp endorsement") {
          return ref === "police" || ref.includes("pnp") || trk === "police" || trk === "pnp endorsement";
        }
        return ref === targetTrack || trk === targetTrack;
      });
    }
    if (query.zone && query.zone !== "ALL") {
      entries = entries.filter((e) => e.locationZone === query.zone);
    }
    if (query.jurisdiction === "IN") {
      entries = entries.filter((e) => e.withinJurisdiction);
    } else if (query.jurisdiction === "OUT") {
      entries = entries.filter((e) => !e.withinJurisdiction);
    }
    if (q) {
      entries = entries.filter(
        (e) =>
          e.entryNo.toLowerCase().includes(q) ||
          e.logbookRef.toLowerCase().includes(q) ||
          e.complainantName.toLowerCase().includes(q) ||
          e.respondentName.toLowerCase().includes(q) ||
          e.natureOfComplaint.toLowerCase().includes(q) ||
          e.placeOfIncident.toLowerCase().includes(q)
      );
    }

    const filename = query.month
      ? `BBMS-Malamig-Summary-${query.month}.csv`
      : "BBMS-Malamig-Filtered-Registry.csv";

    await writeAuditLog({
      actor: profile.fullName,
      actorId: profile.userId,
      role: profile.role,
      action: "EXPORT_CSV",
      entityId: filename,
      details: `Server-exported ${entries.length} masked blotter rows to ${filename}. Contacts, addresses, and ages masked.`,
    });

    const csv = buildMaskedBlotterCsv(entries);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  })

  // Captain-only real Neon Postgres JSON backup snapshot
  .get("/backup/snapshot", async ({ set }) => {
    const authz = await requireCapability("admin", "GET /api/backup/snapshot");
    if (!authz.ok) {
      set.status = authz.status;
      return { ok: false, error: authz.error };
    }
    const { profile } = authz;

    const [entries, settings, auditRows, staffRows] = await Promise.all([
      fetchAllBlotterEntries(profile.role),
      getSettingsRow(),
      db.select().from(schema.auditLogs).orderBy(desc(schema.auditLogs.timestamp)),
      db.select().from(schema.staffProfiles),
    ]);

    const exportedAt = new Date().toISOString();
    await db
      .insert(schema.systemSettings)
      .values({ id: "default", ...settings, lastBackupAt: exportedAt })
      .onConflictDoUpdate({
        target: schema.systemSettings.id,
        set: { lastBackupAt: exportedAt },
      });

    await writeAuditLog({
      actor: profile.fullName,
      actorId: profile.userId,
      role: profile.role,
      action: "SNAPSHOT_EXPORT",
      entityId: "neon_postgres_snapshot",
      details: `Exported full Neon Postgres backup snapshot (${entries.length} blotters, ${staffRows.length} staff, ${auditRows.length} audit logs).`,
    });

    const filename = `BBMS-Malamig-Snapshot-${exportedAt.slice(0, 10)}.json`;
    const payload = JSON.stringify(
      {
        exportedAt,
        exportedBy: profile.fullName,
        counts: {
          blotters: entries.length,
          staff: staffRows.length,
          auditLogs: auditRows.length,
        },
        settings: { ...settings, lastBackupAt: exportedAt },
        staff: staffRows.map(serializeStaffProfile),
        blotters: entries,
        auditLogs: auditRows,
      },
      null,
      2
    );

    return new Response(payload, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  })

  // Captain-only paginated audit log query
  .get("/audit", async ({ query, set }) => {
    const authz = await requireCapability("admin", "GET /api/audit");
    if (!authz.ok) {
      set.status = authz.status;
      return { ok: false, error: authz.error };
    }
    let rows = await db
      .select()
      .from(schema.auditLogs)
      .orderBy(desc(schema.auditLogs.timestamp));

    const q = (query.q ?? "").trim().toLowerCase();
    if (query.action && query.action !== "ALL") {
      rows = rows.filter((r) => r.action === query.action);
    }
    if (query.role && query.role !== "ALL") {
      rows = rows.filter((r) => r.role === query.role);
    }
    if (q) {
      rows = rows.filter(
        (r) =>
          r.actor.toLowerCase().includes(q) ||
          r.entityId.toLowerCase().includes(q) ||
          r.details.toLowerCase().includes(q) ||
          r.action.toLowerCase().includes(q)
      );
    }

    const total = rows.length;
    const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
    const pageSize = Math.min(200, Math.max(1, Number.parseInt(query.pageSize ?? "50", 10) || 50));
    const start = (page - 1) * pageSize;
    return {
      ok: true,
      auditLogs: rows.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  })

  // Blotters: create
  .post(
    "/blotters",
    async ({ body, set }) => {
      await ensurePaperSchema();
      const authz = await requireCapability("encode", "POST /api/blotters");
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      // Date rules (Philippine time): no future dates or times, and the incident
      // cannot be later than the filing date. Checked before anything is written.
      const dateErrors = validateBlotterDates({
        dateFiled: body.dateFiled,
        incidentDate: body.incidentDate,
        incidentTime: body.incidentTime,
      });
      const firstDateError =
        dateErrors.dateFiled ?? dateErrors.incidentDate ?? dateErrors.incidentTime;
      if (firstDateError) {
        set.status = 400;
        return { ok: false, error: firstDateError, fieldErrors: dateErrors };
      }

      const isDraft = body.saveAsDraft === true || body.status === "Draft";
      const assignedEntryNo = isDraft ? null : await getNextEntryNumberFromDb();
      const id = assignedEntryNo
        ? assignedEntryNo.toLowerCase()
        : `draft-${crypto.randomUUID().slice(0, 8)}`;
      const displayEntryNo = assignedEntryNo ?? "DRAFT";
      const nowIso = new Date().toISOString();
      const normalizedLogbookRef =
        body.logbookRef.trim() ||
        (assignedEntryNo ? `Book 2, p. ${assignedEntryNo.slice(-2)}` : "Draft Intake");

      // Guard against duplicate physical logbook references (e.g., double-click or re-encoding the same page)
      if (body.logbookRef.trim()) {
        const dupRows = await db
          .select({ entryNo: schema.blotterEntries.entryNo })
          .from(schema.blotterEntries)
          .where(
            drizzleSql`lower(trim(${schema.blotterEntries.logbookRef})) = lower(${normalizedLogbookRef}) AND ${schema.blotterEntries.status} NOT IN ('Voided', 'Discarded')`
          )
          .limit(1);
        if (dupRows[0]) {
          set.status = 409;
          return {
            ok: false,
            error: `Logbook reference "${normalizedLogbookRef}" is already used by ${dupRows[0].entryNo ?? "a draft record"}. Check the page number or open it to add Supplementary Info.`,
          };
        }
      }
      const locationZone = body.withinJurisdiction
        ? body.locationZone
        : "Outside Barangay Malamig";
      const coords = getZoneCoords(locationZone, displayEntryNo);

      const complainantAddressParts = body.complainantAddressParts as AddressParts | undefined;
      const respondentAddressParts = body.isUnidentified
        ? undefined
        : (body.respondentAddressParts as AddressParts | undefined);
      const placeOfIncidentParts = body.placeOfIncidentParts as AddressParts | undefined;

      const addressNeedsReview =
        addressesNeedReview(
          complainantAddressParts,
          respondentAddressParts,
          placeOfIncidentParts
        ) || undefined;

      const verificationStatus = body.verificationStatus as VerificationStatus;
      const sourceMode = body.sourceMode as "manual" | "ocr_assisted";
      const triageTrack = body.triageTrack as TriageTrack;
      const status: CaseStatus = isDraft ? "Draft" : (body.status as CaseStatus);

      await db.insert(schema.blotterEntries).values({
        id,
        entryNo: assignedEntryNo,
        logbookRef: normalizedLogbookRef,
        dateFiled: body.dateFiled,
        complainantName: body.complainantName.trim(),
        age: body.age ?? null,
        sex: body.sex,
        civilStatus: body.civilStatus,
        complainantAddress: body.complainantAddress.trim(),
        complainantContact: body.complainantContact.trim(),
        respondentName: body.isUnidentified ? "UNKNOWN" : body.respondentName.trim(),
        isUnidentified: body.isUnidentified,
        respondentAddress: body.isUnidentified ? "" : body.respondentAddress.trim(),
        respondentContact: body.isUnidentified ? "" : body.respondentContact.trim(),
        respondentIsResident: body.isUnidentified ? false : body.respondentIsResident,
        incidentDate: body.incidentDate,
        incidentTime: body.incidentTime,
        placeOfIncident: body.placeOfIncident.trim(),
        locationZone,
        lat: body.withinJurisdiction ? coords.lat : null,
        lng: body.withinJurisdiction ? coords.lng : null,
        natureOfComplaint: body.natureOfComplaint,
        statementOfComplaint: body.statementOfComplaint.trim(),
        withinJurisdiction: body.withinJurisdiction,
        triageTrack,
        status,
        referredTo: body.referredTo?.trim() || null,
        sourceMode,
        scanImageDataUrl: body.scanObjectKey ? null : (body.scanImageDataUrl ?? null),
        scanObjectKey: body.scanObjectKey ?? null,
        verificationStatus,
        verifiedBy: verificationStatus === "Verified" ? profile.fullName : null,
        verifiedAt: verificationStatus === "Verified" ? nowIso : null,
        complainantAddressParts: complainantAddressParts ?? null,
        respondentAddressParts: respondentAddressParts ?? null,
        placeOfIncidentParts: placeOfIncidentParts ?? null,
        addressNeedsReview: addressNeedsReview ?? null,
        isLocked: false,
        lockedAt: null,
        encodedBy: profile.fullName,
        encodedById: profile.userId,
      });

      const initialUpdate: CaseUpdate = {
        id: `${id}-u1`,
        timestamp: nowIso,
        author: profile.fullName,
        authorRole: profile.role,
        updateType: "status_change",
        notes: isDraft
          ? `Saved as Draft awaiting complainant confirmation (${normalizedLogbookRef}).`
          : `Encoded via ${
              sourceMode === "ocr_assisted"
                ? verificationStatus === "Verified"
                  ? "OCR-assisted extraction (verified against the paper form)"
                  : "OCR-assisted extraction (PENDING VERIFICATION)"
                : "direct 1:1 manual intake"
            } (${body.logbookRef || "Physical Form"}) and referred to ${body.referredTo || triageTrack}.`,
      };

      await db.insert(schema.caseUpdates).values({
        ...initialUpdate,
        entryId: id,
      });

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: isDraft
          ? "CREATE_DRAFT"
          : sourceMode === "ocr_assisted"
          ? "OCR_EXTRACT"
          : "CREATE_ENTRY",
        entityId: displayEntryNo === "DRAFT" ? id : displayEntryNo,
        details: isDraft
          ? `Created blotter draft (${body.natureOfComplaint}) awaiting complainant confirmation.`
          : `Created blotter ${displayEntryNo} (${body.natureOfComplaint}) — Referred to ${body.referredTo || triageTrack}. Record state: ${verificationStatus}.`,
      });

      const created: BlotterEntry = {
        id,
        entryNo: displayEntryNo,
        logbookRef: normalizedLogbookRef,
        dateFiled: body.dateFiled,
        complainantName: body.complainantName.trim(),
        age: body.age ?? null,
        sex: body.sex,
        civilStatus: body.civilStatus,
        complainantAddress: body.complainantAddress.trim(),
        complainantContact: body.complainantContact.trim(),
        respondentName: body.isUnidentified ? "UNKNOWN" : body.respondentName.trim(),
        isUnidentified: body.isUnidentified,
        respondentAddress: body.isUnidentified ? "" : body.respondentAddress.trim(),
        respondentContact: body.isUnidentified ? "" : body.respondentContact.trim(),
        respondentIsResident: body.isUnidentified ? false : body.respondentIsResident,
        incidentDate: body.incidentDate,
        incidentTime: body.incidentTime,
        placeOfIncident: body.placeOfIncident.trim(),
        locationZone,
        lat: body.withinJurisdiction ? coords.lat : null,
        lng: body.withinJurisdiction ? coords.lng : null,
        natureOfComplaint: body.natureOfComplaint,
        statementOfComplaint: body.statementOfComplaint.trim(),
        withinJurisdiction: body.withinJurisdiction,
        triageTrack,
        status,
        referredTo: body.referredTo?.trim() || undefined,
        sourceMode,
        scanImageDataUrl: body.scanImageDataUrl ?? undefined,
        scanObjectKey: body.scanObjectKey ?? undefined,
        verificationStatus,
        verifiedBy: verificationStatus === "Verified" ? profile.fullName : undefined,
        verifiedAt: verificationStatus === "Verified" ? nowIso : undefined,
        complainantAddressParts,
        respondentAddressParts,
        placeOfIncidentParts,
        addressNeedsReview,
        isLocked: false,
        encodedBy: profile.fullName,
        updates: [initialUpdate],
        statusHistory: [],
        corrections: [],
        correctionRequests: [],
        confirmations: [],
        supplementaryInfo: [],
      };

      return { ok: true, entry: created, audit };
    },
    {
      body: t.Object({
        logbookRef: t.String(),
        dateFiled: t.String(),
        complainantName: t.String(),
        age: t.Nullable(t.Number()),
        sex: t.String(),
        civilStatus: t.String(),
        complainantAddress: t.String(),
        complainantContact: t.String(),
        respondentName: t.String(),
        isUnidentified: t.Boolean(),
        respondentAddress: t.String(),
        respondentContact: t.String(),
        respondentIsResident: t.Boolean(),
        incidentDate: t.String(),
        incidentTime: t.String(),
        placeOfIncident: t.String(),
        locationZone: t.String(),
        natureOfComplaint: t.String(),
        statementOfComplaint: t.String(),
        withinJurisdiction: t.Boolean(),
        triageTrack: t.String(),
        status: t.String(),
        saveAsDraft: t.Optional(t.Boolean()),
        referredTo: t.Optional(t.String()),
        sourceMode: t.Union([t.Literal("manual"), t.Literal("ocr_assisted")]),
        scanImageDataUrl: t.Optional(t.String()),
        scanObjectKey: t.Optional(t.String()),
        verificationStatus: t.Union([
          t.Literal("Pending Verification"),
          t.Literal("Verified"),
        ]),
        complainantAddressParts: t.Optional(t.Any()),
        respondentAddressParts: t.Optional(t.Any()),
        placeOfIncidentParts: t.Optional(t.Any()),
      }),
    }
  )

  // Blotters: verify OCR record
  .post("/blotters/:id/verify", async ({ params, set }) => {
    const authz = await requireCapability("verify", `POST /api/blotters/${params.id}/verify`);
    if (!authz.ok) {
      set.status = authz.status;
      return { ok: false, error: authz.error };
    }
    const { profile } = authz;

    const rows = await db
      .select()
      .from(schema.blotterEntries)
      .where(eq(schema.blotterEntries.id, params.id))
      .limit(1);
    const target = rows[0];
    if (!target) {
      set.status = 404;
      return { ok: false, error: "Blotter entry not found." };
    }
    if (target.verificationStatus === "Verified") {
      return { ok: true, alreadyVerified: true };
    }

    const nowIso = new Date().toISOString();
    await db
      .update(schema.blotterEntries)
      .set({
        verificationStatus: "Verified",
        verifiedBy: profile.fullName,
        verifiedAt: nowIso,
      })
      .where(eq(schema.blotterEntries.id, params.id));

    const update: CaseUpdate = {
      id: `${target.entryNo}-verify-${Date.now()}`,
      timestamp: nowIso,
      author: profile.fullName,
      authorRole: profile.role,
      updateType: "status_change",
      notes:
        "Extracted fields checked against the physical form. Record marked Verified and now counts in dashboards.",
    };
    await db.insert(schema.caseUpdates).values({ ...update, entryId: target.id });

    const audit = await writeAuditLog({
      actor: profile.fullName,
      actorId: profile.userId,
      role: profile.role,
      action: "VERIFY_ENTRY",
      entityId: target.entryNo ?? target.id,
      details: "Confirmed OCR-extracted fields against the physical form. State: Verified.",
    });

    return { ok: true, verifiedBy: profile.fullName, verifiedAt: nowIso, update, audit };
  })

  // Blotters: confirm unlisted street address and clear "Address needs review" flag
  .post("/blotters/:id/confirm-address", async ({ params, set }) => {
    const authz = await requireCapability(
      "verify",
      `POST /api/blotters/${params.id}/confirm-address`
    );
    if (!authz.ok) {
      set.status = authz.status;
      return { ok: false, error: authz.error };
    }
    const { profile } = authz;

    const rows = await db
      .select()
      .from(schema.blotterEntries)
      .where(eq(schema.blotterEntries.id, params.id))
      .limit(1);
    const target = rows[0];
    if (!target) {
      set.status = 404;
      return { ok: false, error: "Blotter entry not found." };
    }

    await db
      .update(schema.blotterEntries)
      .set({ addressNeedsReview: false })
      .where(eq(schema.blotterEntries.id, params.id));

    const audit = await writeAuditLog({
      actor: profile.fullName,
      actorId: profile.userId,
      role: profile.role,
      action: "CONFIRM_ADDRESS",
      entityId: target.entryNo ?? target.id,
      details: "Confirmed unlisted street address as accurate and cleared review flag.",
    });

    return { ok: true, addressNeedsReview: false, audit };
  })

  // Blotters: lock narrative
  .post("/blotters/:id/lock", async ({ params, set }) => {
    const authz = await requireCapability("lock", `POST /api/blotters/${params.id}/lock`);
    if (!authz.ok) {
      set.status = authz.status;
      return { ok: false, error: authz.error };
    }
    const { profile } = authz;

    const rows = await db
      .select()
      .from(schema.blotterEntries)
      .where(eq(schema.blotterEntries.id, params.id))
      .limit(1);
    const target = rows[0];
    if (!target) {
      set.status = 404;
      return { ok: false, error: "Blotter entry not found." };
    }

    const nowIso = new Date().toISOString();
    await db
      .update(schema.blotterEntries)
      .set({ isLocked: true, lockedAt: nowIso })
      .where(eq(schema.blotterEntries.id, params.id));

    const update: CaseUpdate = {
      id: `${target.entryNo}-lock-${Date.now()}`,
      timestamp: nowIso,
      author: profile.fullName,
      authorRole: profile.role,
      updateType: "status_change",
      notes: "Original blotter narrative finalized and locked (append-only record integrity active).",
    };
    await db.insert(schema.caseUpdates).values({ ...update, entryId: target.id });

    const audit = await writeAuditLog({
      actor: profile.fullName,
      actorId: profile.userId,
      role: profile.role,
      action: "LOCK_ENTRY",
      entityId: target.entryNo ?? target.id,
      details: "Finalized and locked original blotter narrative.",
    });

    return { ok: true, lockedAt: nowIso, update, audit };
  })

  // Blotters: add case update / status change
  .post(
    "/blotters/:id/updates",
    async ({ params, body, set }) => {
      const authz = await requireCapability(
        "update_status",
        `POST /api/blotters/${params.id}/updates`
      );
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const rows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, params.id))
        .limit(1);
      const target = rows[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Blotter entry not found." };
      }

      const normalizedTarget = normalizeLegacyCaseStatus(
        target.status,
        target.triageTrack,
        target.referredTo
      );
      if (
        !canViewCase(
          profile.role,
          normalizedTarget.status,
          normalizedTarget.referredTo,
          target.triageTrack
        )
      ) {
        set.status = 403;
        return { ok: false, error: "Your role cannot modify cases with this status." };
      }

      if (body.newStatus && !allowedStatusChanges(profile.role).includes(body.newStatus as CaseStatus)) {
        set.status = 403;
        return { ok: false, error: `Role ${profile.role} cannot set status to ${body.newStatus}.` };
      }

      if (body.newTrack && profile.role !== "captain" && profile.role !== "desk_officer") {
        set.status = 403;
        return { ok: false, error: "Only the Barangay Captain or Desk Officer may change Referred To." };
      }

      const nowIso = new Date().toISOString();
      const reason = body.notes.trim();
      const newHistory: StatusHistoryItem[] = [];

      const pushHistory = (
        kind: StatusHistoryItem["kind"],
        from: string,
        to: string,
        referredTo?: string
      ) => {
        newHistory.push({
          id: `${target.entryNo}-h-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: nowIso,
          actor: profile.fullName,
          role: profile.role,
          kind,
          from,
          to,
          referredTo,
          reason,
        });
      };

      if (body.newStatus && body.newStatus !== target.status) {
        pushHistory("status", target.status, body.newStatus, body.referredTo);
      }
      if (body.newTrack && body.newTrack !== target.triageTrack) {
        pushHistory("track", target.triageTrack, body.newTrack);
      }
      if (body.referredTo !== undefined && body.referredTo !== (target.referredTo ?? "")) {
        pushHistory("referral", target.referredTo ?? "None", body.referredTo, body.referredTo);
      }

      await db
        .update(schema.blotterEntries)
        .set({
          status: (body.newStatus as CaseStatus) ?? target.status,
          triageTrack: (body.newTrack as TriageTrack) ?? target.triageTrack,
          referredTo: body.referredTo !== undefined ? body.referredTo : target.referredTo,
        })
        .where(eq(schema.blotterEntries.id, target.id));

      for (const h of newHistory) {
        await db.insert(schema.statusHistory).values({
          id: h.id,
          entryId: target.id,
          timestamp: h.timestamp,
          actor: h.actor,
          role: h.role,
          kind: h.kind,
          fromValue: h.from,
          toValue: h.to,
          referredTo: h.referredTo ?? null,
          reason: h.reason,
        });
      }

      const update: CaseUpdate = {
        id: `${target.entryNo}-u-${Date.now()}`,
        timestamp: nowIso,
        author: profile.fullName,
        authorRole: profile.role,
        updateType: body.updateType as CaseUpdate["updateType"],
        notes: reason,
      };
      await db.insert(schema.caseUpdates).values({ ...update, entryId: target.id });

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: "ADD_UPDATE",
        entityId: target.entryNo ?? target.id,
        details: `Added ${body.updateType.replace("_", " ")} update${
          body.newStatus ? ` (Status → ${body.newStatus})` : ""
        }.`,
      });

      return { ok: true, update, statusHistory: newHistory, audit };
    },
    {
      body: t.Object({
        updateType: t.String(),
        notes: t.String(),
        newStatus: t.Optional(t.String()),
        newTrack: t.Optional(t.String()),
        referredTo: t.Optional(t.String()),
      }),
    }
  )

  // Blotters: add supplementary info (Desk Officer & Captain; preserves original details & entry number)
  .post(
    "/blotters/:id/supplementary",
    async ({ params, body, set }) => {
      await ensurePaperSchema();
      const authz = await requireCapability(
        "supplementary_info",
        `POST /api/blotters/${params.id}/supplementary`
      );
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const trimmedNotes = body.notes.trim();
      if (!trimmedNotes) {
        set.status = 400;
        return { ok: false, error: "Supplementary info text is required." };
      }

      const rows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, params.id))
        .limit(1);
      const target = rows[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Blotter record not found." };
      }
      const normalizedTarget = normalizeLegacyCaseStatus(
        target.status,
        target.triageTrack,
        target.referredTo
      );
      if (normalizedTarget.status !== "Pending") {
        set.status = 400;
        return {
          ok: false,
          error: "Supplementary information can only be added to records with status Pending.",
        };
      }

      const nowIso = new Date().toISOString();
      const suppItem: SupplementaryInfoItem = {
        id: `${target.id}-supp-${Date.now()}`,
        entryId: target.id,
        content: trimmedNotes,
        addedBy: profile.fullName,
        addedByRole: profile.role,
        dateAdded: nowIso,
      };
      await db.insert(schema.supplementaryInformation).values(suppItem);

      const entityRef = target.entryNo ?? target.id;
      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: "ADD_SUPPLEMENTARY",
        entityId: entityRef,
        details: `Added supplementary info to ${entityRef}: ${trimmedNotes.slice(0, 140)}`,
      });

      return { ok: true, supplementaryInfo: suppItem, audit };
    },
    {
      body: t.Object({
        notes: t.String(),
      }),
    }
  )

  // Group 4: Update a Draft record's details before confirmation (never allowed on registered records)
  .patch(
    "/blotters/:id/draft",
    async ({ params, body, set }) => {
      const authz = await requireCapability("encode", `PATCH /api/blotters/${params.id}/draft`);
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }

      const rows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, params.id))
        .limit(1);
      const target = rows[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Draft blotter not found." };
      }
      if (target.status !== "Draft") {
        set.status = 403;
        return {
          ok: false,
          error: "Registered records cannot be edited directly. Submit a Correction Request instead.",
        };
      }

      const patch: Record<string, unknown> = {};
      if (body.complainantName !== undefined) patch.complainantName = body.complainantName.trim();
      if (body.complainantAddress !== undefined) patch.complainantAddress = body.complainantAddress.trim();
      if (body.complainantContact !== undefined) patch.complainantContact = body.complainantContact.trim();
      if (body.respondentName !== undefined) patch.respondentName = body.respondentName.trim();
      if (body.respondentAddress !== undefined) patch.respondentAddress = body.respondentAddress.trim();
      if (body.respondentContact !== undefined) patch.respondentContact = body.respondentContact.trim();
      if (body.placeOfIncident !== undefined) patch.placeOfIncident = body.placeOfIncident.trim();
      if (body.natureOfComplaint !== undefined) patch.natureOfComplaint = body.natureOfComplaint;
      if (body.statementOfComplaint !== undefined) patch.statementOfComplaint = body.statementOfComplaint.trim();

      if (Object.keys(patch).length > 0) {
        await db
          .update(schema.blotterEntries)
          .set(patch)
          .where(eq(schema.blotterEntries.id, target.id));
      }

      return { ok: true, updated: patch };
    },
    {
      body: t.Object({
        complainantName: t.Optional(t.String()),
        complainantAddress: t.Optional(t.String()),
        complainantContact: t.Optional(t.String()),
        respondentName: t.Optional(t.String()),
        respondentAddress: t.Optional(t.String()),
        respondentContact: t.Optional(t.String()),
        placeOfIncident: t.Optional(t.String()),
        natureOfComplaint: t.Optional(t.String()),
        statementOfComplaint: t.Optional(t.String()),
      }),
    }
  )

  // Group 4: Complainant confirmation step (Confirmed -> assigns entryNo, For Correction -> stays Draft, Discarded -> Discarded)
  .post(
    "/blotters/:id/confirm",
    async ({ params, body, set }) => {
      await ensurePaperSchema();
      const authz = await requireCapability("encode", `POST /api/blotters/${params.id}/confirm`);
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const rows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, params.id))
        .limit(1);
      const target = rows[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Blotter draft not found." };
      }
      if (target.status !== "Draft") {
        set.status = 400;
        return { ok: false, error: "Only Draft records can be confirmed or discarded." };
      }

      const nowIso = new Date().toISOString();
      const result = body.result as ConfirmationResult;
      const confirmedBy = (body.confirmedBy || target.complainantName).trim();
      const confirmation: BlotterConfirmation = {
        id: `${target.id}-conf-${Date.now()}`,
        entryId: target.id,
        result,
        confirmedBy,
        assistedBy: profile.fullName,
        assistedByRole: profile.role,
        notes: body.notes?.trim() || undefined,
        confirmedAt: nowIso,
      };
      await db.insert(schema.blotterConfirmations).values({
        ...confirmation,
        notes: confirmation.notes ?? null,
      });

      let assignedEntryNo = target.entryNo ?? null;
      let nextStatus: CaseStatus = "Draft";
      let statusHistItem: StatusHistoryItem | undefined;

      if (result === "Confirmed") {
        assignedEntryNo = assignedEntryNo ?? (await getNextEntryNumberFromDb());
        const wantsReferred =
          target.triageTrack === "Police" ||
          target.triageTrack === "PNP Endorsement" ||
          target.triageTrack === "External Referral" ||
          body.targetStatus === "Referred";
        nextStatus = wantsReferred ? "Referred" : "Pending";
        const coords = getZoneCoords(target.locationZone, assignedEntryNo);
        await db
          .update(schema.blotterEntries)
          .set({
            entryNo: assignedEntryNo,
            status: nextStatus,
            lat: target.withinJurisdiction ? coords.lat : null,
            lng: target.withinJurisdiction ? coords.lng : null,
          })
          .where(eq(schema.blotterEntries.id, target.id));

        statusHistItem = {
          id: `${target.id}-h-confirm-${Date.now()}`,
          timestamp: nowIso,
          actor: profile.fullName,
          role: profile.role,
          kind: "status",
          from: "Draft",
          to: nextStatus,
          referredTo: target.referredTo ?? undefined,
          reason: `Confirmed by complainant ${confirmedBy} (assisted by ${profile.fullName}). Assigned ${assignedEntryNo}.`,
        };
        await db.insert(schema.statusHistory).values({
          id: statusHistItem.id,
          entryId: target.id,
          timestamp: statusHistItem.timestamp,
          actor: statusHistItem.actor,
          role: statusHistItem.role,
          kind: statusHistItem.kind,
          fromValue: statusHistItem.from,
          toValue: statusHistItem.to,
          referredTo: statusHistItem.referredTo ?? null,
          reason: statusHistItem.reason,
        });
      } else if (result === "Discarded") {
        nextStatus = "Discarded";
        await db
          .update(schema.blotterEntries)
          .set({ status: "Discarded" })
          .where(eq(schema.blotterEntries.id, target.id));

        statusHistItem = {
          id: `${target.id}-h-discard-${Date.now()}`,
          timestamp: nowIso,
          actor: profile.fullName,
          role: profile.role,
          kind: "status",
          from: "Draft",
          to: "Discarded",
          reason: body.notes?.trim() || `Draft discarded by ${profile.fullName}.`,
        };
        await db.insert(schema.statusHistory).values({
          id: statusHistItem.id,
          entryId: target.id,
          timestamp: statusHistItem.timestamp,
          actor: statusHistItem.actor,
          role: statusHistItem.role,
          kind: statusHistItem.kind,
          fromValue: statusHistItem.from,
          toValue: statusHistItem.to,
          referredTo: null,
          reason: statusHistItem.reason,
        });
      }

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: result === "Discarded" ? "DISCARD_DRAFT" : "CONFIRM_ENTRY",
        entityId: assignedEntryNo ?? target.id,
        details:
          result === "Confirmed"
            ? `Complainant ${confirmedBy} confirmed draft; registered as ${assignedEntryNo} (${nextStatus}).`
            : result === "Discarded"
            ? `Draft discarded (status set to Discarded; record retained).`
            : `Complainant ${confirmedBy} marked draft For Correction.${body.notes ? ` Notes: ${body.notes.trim()}` : ""}`,
      });

      return {
        ok: true,
        entryNo: assignedEntryNo ?? "DRAFT",
        status: nextStatus,
        confirmation,
        statusHistory: statusHistItem ? [statusHistItem] : [],
        audit,
      };
    },
    {
      body: t.Object({
        result: t.Union([
          t.Literal("Confirmed"),
          t.Literal("For Correction"),
          t.Literal("Discarded"),
        ]),
        confirmedBy: t.Optional(t.String()),
        notes: t.Optional(t.String()),
        targetStatus: t.Optional(t.String()),
      }),
    }
  )

  // Group 3: Submit a Correction or Voiding request (Desk Officer or Captain; Captain reviews)
  .post(
    "/blotters/:id/correction-requests",
    async ({ params, body, set }) => {
      await ensurePaperSchema();
      const authz = await requireCapability(
        "request_correction",
        `POST /api/blotters/${params.id}/correction-requests`
      );
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const rows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, params.id))
        .limit(1);
      const target = rows[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Blotter record not found." };
      }
      if (isInactiveCaseStatus(target.status)) {
        set.status = 400;
        return { ok: false, error: "Cannot submit a request on a Draft, Voided, or Discarded record." };
      }

      const requestType = body.requestType as CorrectionRequestType;
      const reason = body.reason.trim();
      if (!reason) {
        set.status = 400;
        return { ok: false, error: "A written reason is required." };
      }

      let field: string | null = null;
      let fieldLabel: string | null = null;
      let previousValue = "";
      let proposedValue = "";

      if (requestType === "Correction") {
        const f = body.field as CorrectableField;
        const proposed = (body.proposedValue ?? "").trim();
        if (!(f in CORRECTABLE_FIELDS) || !proposed) {
          set.status = 400;
          return { ok: false, error: "Select a valid field and enter the proposed value." };
        }
        field = f;
        fieldLabel = CORRECTABLE_FIELDS[f];
        previousValue = String(target[f] ?? "");
        proposedValue = proposed;
        if (previousValue === proposedValue) {
          set.status = 400;
          return { ok: false, error: "Proposed value matches the current value." };
        }
      } else {
        previousValue = target.status;
        proposedValue = "Voided";
      }

      const nowIso = new Date().toISOString();
      const reqId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await db.insert(schema.correctionRequests).values({
        id: reqId,
        entryId: target.id,
        requestType,
        field,
        fieldLabel,
        reason,
        previousValue,
        proposedValue,
        requestedBy: profile.fullName,
        requestedByRole: profile.role,
        requestStatus: "Pending",
        reviewedBy: null,
        reviewNotes: null,
        requestedAt: nowIso,
        reviewedAt: null,
      });

      const createdReq: CorrectionRequest = {
        id: reqId,
        entryId: target.id,
        entryNo: target.entryNo ?? "DRAFT",
        requestType,
        field: field ?? undefined,
        fieldLabel: fieldLabel ?? undefined,
        reason,
        previousValue,
        proposedValue,
        requestedBy: profile.fullName,
        requestedByRole: profile.role,
        requestStatus: "Pending",
        requestedAt: nowIso,
      };

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: requestType === "Voiding" ? "REQUEST_VOID" : "REQUEST_CORRECTION",
        entityId: target.entryNo ?? target.id,
        details:
          requestType === "Voiding"
            ? `Submitted Voiding request. Reason: ${reason}`
            : `Submitted Correction request on ${fieldLabel} ("${previousValue}" → "${proposedValue}"). Reason: ${reason}`,
      });

      return { ok: true, request: createdReq, audit };
    },
    {
      body: t.Object({
        requestType: t.Union([t.Literal("Correction"), t.Literal("Voiding")]),
        field: t.Optional(t.String()),
        proposedValue: t.Optional(t.String()),
        reason: t.String(),
      }),
    }
  )

  // Group 3: Captain approves or rejects a pending Correction / Voiding request
  .post(
    "/correction-requests/:reqId/review",
    async ({ params, body, set }) => {
      await ensurePaperSchema();
      const authz = await requireCapability(
        "correct",
        `POST /api/correction-requests/${params.reqId}/review`
      );
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const reqRows = await db
        .select()
        .from(schema.correctionRequests)
        .where(eq(schema.correctionRequests.id, params.reqId))
        .limit(1);
      const req = reqRows[0];
      if (!req) {
        set.status = 404;
        return { ok: false, error: "Correction request not found." };
      }
      if (req.requestStatus !== "Pending") {
        set.status = 400;
        return { ok: false, error: `Request has already been ${req.requestStatus.toLowerCase()}.` };
      }

      const entryRows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, req.entryId))
        .limit(1);
      const target = entryRows[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Associated blotter record not found." };
      }

      const nowIso = new Date().toISOString();
      const decision = body.decision;
      const reviewNotes = body.reviewNotes?.trim() || null;

      await db
        .update(schema.correctionRequests)
        .set({
          requestStatus: decision,
          reviewedBy: profile.fullName,
          reviewNotes,
          reviewedAt: nowIso,
        })
        .where(eq(schema.correctionRequests.id, req.id));

      if (decision === "Approved") {
        if (req.requestType === "Correction" && req.field && req.field in CORRECTABLE_FIELDS) {
          const patch: Record<string, unknown> = { [req.field]: req.proposedValue };
          if (req.field === "locationZone") {
            const coords = getZoneCoords(req.proposedValue, target.entryNo ?? target.id);
            patch.lat = target.withinJurisdiction ? coords.lat : null;
            patch.lng = target.withinJurisdiction ? coords.lng : null;
          }
          await db
            .update(schema.blotterEntries)
            .set(patch)
            .where(eq(schema.blotterEntries.id, target.id));

          await db.insert(schema.correctionRecords).values({
            id: `${target.id}-corr-${Date.now()}`,
            entryId: target.id,
            timestamp: nowIso,
            actor: profile.fullName,
            role: profile.role,
            field: req.field,
            fieldLabel: req.fieldLabel ?? req.field,
            previousValue: req.previousValue,
            newValue: req.proposedValue,
            reason: `${req.reason}${reviewNotes ? ` (Captain note: ${reviewNotes})` : ""}`,
          });
        } else if (req.requestType === "Voiding") {
          await db
            .update(schema.blotterEntries)
            .set({ status: "Voided" })
            .where(eq(schema.blotterEntries.id, target.id));

          await db.insert(schema.statusHistory).values({
            id: `${target.id}-h-void-${Date.now()}`,
            entryId: target.id,
            timestamp: nowIso,
            actor: profile.fullName,
            role: profile.role,
            kind: "status",
            fromValue: target.status,
            toValue: "Voided",
            referredTo: null,
            reason: `Approved voiding request by ${req.requestedBy}: ${req.reason}`,
          });
        }
      }

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: "REVIEW_REQUEST",
        entityId: target.entryNo ?? target.id,
        details: `${decision} ${req.requestType} request (${req.id}) submitted by ${req.requestedBy}.${reviewNotes ? ` Notes: ${reviewNotes}` : ""}`,
      });

      return { ok: true, decision, reviewedBy: profile.fullName, reviewedAt: nowIso, audit };
    },
    {
      body: t.Object({
        decision: t.Union([t.Literal("Approved"), t.Literal("Rejected")]),
        reviewNotes: t.Optional(t.String()),
      }),
    }
  )

  // Group 5: Persist match verification result to record_match table
  .post(
    "/record-matches",
    async ({ body, set }) => {
      await ensurePaperSchema();
      const authz = await requireCapability("encode", "POST /api/record-matches");
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const nowIso = new Date().toISOString();
      const id = `match-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await db.insert(schema.recordMatch).values({
        id,
        sourceEntryId: body.sourceEntryId ?? null,
        matchedEntryId: body.matchedEntryId,
        personMatch: body.personMatch,
        incidentMatch: body.incidentMatch,
        verifiedBy: profile.fullName,
        verifiedByRole: profile.role,
        verifiedAt: nowIso,
        notes: body.notes?.trim() || null,
      });

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: "VERIFY_MATCH",
        entityId: body.matchedEntryId,
        details: `Verified possible match against ${body.matchedEntryId}: ${body.personMatch}, ${body.incidentMatch}.`,
      });

      return { ok: true, id, verifiedAt: nowIso, audit };
    },
    {
      body: t.Object({
        sourceEntryId: t.Optional(t.String()),
        matchedEntryId: t.String(),
        personMatch: t.Union([t.Literal("same_person"), t.Literal("different_person")]),
        incidentMatch: t.Union([t.Literal("same_incident"), t.Literal("different_incident")]),
        notes: t.Optional(t.String()),
      }),
    }
  )

  // Blotters: Captain-only correction of locked entry
  .post(
    "/blotters/:id/corrections",
    async ({ params, body, set }) => {
      const authz = await requireCapability(
        "correct",
        `POST /api/blotters/${params.id}/corrections`
      );
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const rows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, params.id))
        .limit(1);
      const target = rows[0];
      const field = body.field as CorrectableField;
      const trimmedValue = body.newValue.trim();
      const trimmedReason = body.reason.trim();

      if (!target || !target.isLocked || !trimmedReason || !trimmedValue || !(field in CORRECTABLE_FIELDS)) {
        set.status = 400;
        return { ok: false, error: "Invalid correction payload or record is not locked." };
      }

      const previousValue = String(target[field] ?? "");
      if (previousValue === trimmedValue) {
        set.status = 400;
        return { ok: false, error: "New value matches current value." };
      }

      if (
        field === "natureOfComplaint" &&
        !(COMPLAINT_CATEGORIES as readonly string[]).includes(trimmedValue)
      ) {
        set.status = 400;
        return { ok: false, error: "Nature of complaint must be in the controlled category list." };
      }

      if (
        field === "locationZone" &&
        !MALAMIG_ZONES.some(
          (z) => z.name === trimmedValue && (z.type === "outside") === !target.withinJurisdiction
        )
      ) {
        set.status = 400;
        return { ok: false, error: "Location zone must be in the controlled zone list." };
      }

      const nowIso = new Date().toISOString();
      const label = CORRECTABLE_FIELDS[field];

      const patch: Record<string, unknown> = { [field]: trimmedValue };
      let newLat = target.lat;
      let newLng = target.lng;
      if (field === "placeOfIncident") {
        patch.placeOfIncidentParts = null;
        patch.addressNeedsReview =
          addressesNeedReview(
            target.complainantAddressParts ?? undefined,
            target.respondentAddressParts ?? undefined
          ) || null;
      }
      if (field === "locationZone") {
        const coords = getZoneCoords(trimmedValue, target.entryNo ?? target.id);
        newLat = target.withinJurisdiction ? coords.lat : null;
        newLng = target.withinJurisdiction ? coords.lng : null;
        patch.lat = newLat;
        patch.lng = newLng;
      }

      await db
        .update(schema.blotterEntries)
        .set(patch)
        .where(eq(schema.blotterEntries.id, target.id));

      const correction = {
        id: `${target.entryNo}-corr-${Date.now()}`,
        timestamp: nowIso,
        actor: profile.fullName,
        role: profile.role,
        field,
        fieldLabel: label,
        previousValue,
        newValue: trimmedValue,
        reason: trimmedReason,
      };
      await db.insert(schema.correctionRecords).values({ ...correction, entryId: target.id });

      const update: CaseUpdate = {
        id: `${target.entryNo}-corr-note-${Date.now()}`,
        timestamp: nowIso,
        author: profile.fullName,
        authorRole: profile.role,
        updateType: "addendum",
        notes: `CORRECTION (${label}): previous value kept in history. Reason: ${trimmedReason}`,
      };
      await db.insert(schema.caseUpdates).values({ ...update, entryId: target.id });

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: "CORRECTION",
        entityId: target.entryNo ?? target.id,
        details: `Corrected ${label}. Previous value kept in history. Reason: ${trimmedReason}`,
      });

      return { ok: true, correction, update, lat: newLat, lng: newLng, audit };
    },
    {
      body: t.Object({
        field: t.String(),
        newValue: t.String(),
        reason: t.String(),
      }),
    }
  )

  // Blotters: Captain-only void
  .post(
    "/blotters/:id/void",
    async ({ params, body, set }) => {
      const authz = await requireCapability("void", `POST /api/blotters/${params.id}/void`);
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;

      const rows = await db
        .select()
        .from(schema.blotterEntries)
        .where(eq(schema.blotterEntries.id, params.id))
        .limit(1);
      const target = rows[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Blotter entry not found." };
      }

      const nowIso = new Date().toISOString();
      const lockedAt = target.lockedAt ?? nowIso;

      await db
        .update(schema.blotterEntries)
        .set({ status: "Voided", isLocked: true, lockedAt })
        .where(eq(schema.blotterEntries.id, target.id));

      const update: CaseUpdate = {
        id: `${target.entryNo}-void-${Date.now()}`,
        timestamp: nowIso,
        author: profile.fullName,
        authorRole: profile.role,
        updateType: "admin_void",
        notes: `ADMIN VOID APPROVED — Reason: ${body.reason.trim()}`,
      };
      await db.insert(schema.caseUpdates).values({ ...update, entryId: target.id });

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: "ADMIN_VOID",
        entityId: target.entryNo ?? target.id,
        details: `Admin voided entry with reason: ${body.reason.trim()}`,
      });

      return { ok: true, lockedAt, update, audit };
    },
    {
      body: t.Object({ reason: t.String() }),
    }
  )

  // Settings: Captain-only updates
  .patch(
    "/settings",
    async ({ body, set }) => {
      const authz = await requireCapability("admin", "PATCH /api/settings");
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile } = authz;
      const current = await getSettingsRow();
      const next: SystemSettings = { ...current };
      let audit: AuditLogEntry | null = null;

      if (body.toggleKey) {
        next[body.toggleKey] = !current[body.toggleKey];
        audit = await writeAuditLog({
          actor: profile.fullName,
          actorId: profile.userId,
          role: profile.role,
          action: "SETTINGS_CHANGE",
          entityId: "system_settings",
          details: `Set ${body.toggleKey} to ${next[body.toggleKey] ? "ENABLED" : "DISABLED"}.`,
        });
      }

      if (body.readinessKey && typeof body.readinessValue === "boolean") {
        const key = body.readinessKey as keyof ReadinessChecklist;
        next.readiness = { ...current.readiness, [key]: body.readinessValue };
        audit = await writeAuditLog({
          actor: profile.fullName,
          actorId: profile.userId,
          role: profile.role,
          action: "UPDATE_READINESS",
          entityId: "deployment_readiness",
          details: `${READINESS_LABELS[key]}: ${body.readinessValue ? "CONFIRMED" : "NOT CONFIRMED"}.`,
        });
      }

      if (typeof body.thresholdCount === "number" && typeof body.thresholdDays === "number") {
        const safeCount = Math.min(50, Math.max(1, Math.round(body.thresholdCount)));
        const safeDays = Math.min(365, Math.max(1, Math.round(body.thresholdDays)));
        next.threshold = { count: safeCount, days: safeDays };
        audit = await writeAuditLog({
          actor: profile.fullName,
          actorId: profile.userId,
          role: profile.role,
          action: "THRESHOLD_CHANGE",
          entityId: "threshold_rule",
          details: `Threshold rule changed from ${current.threshold.count} incidents / ${current.threshold.days} days to ${safeCount} incidents / ${safeDays} days.`,
        });
      }

      if (body.runBackup) {
        next.lastBackupAt = new Date().toISOString();
        audit = await writeAuditLog({
          actor: profile.fullName,
          actorId: profile.userId,
          role: profile.role,
          action: "BACKUP_RUN",
          entityId: "backup",
          details: `Recorded Neon Postgres snapshot/backup check at ${next.lastBackupAt}.`,
        });
      }

      await db
        .insert(schema.systemSettings)
        .values({ id: "default", ...next })
        .onConflictDoUpdate({
          target: schema.systemSettings.id,
          set: next,
        });

      return { ok: true, settings: next, audit };
    },
    {
      body: t.Object({
        toggleKey: t.Optional(t.Union([t.Literal("heatmapEnabled"), t.Literal("ocrEnabled")])),
        readinessKey: t.Optional(
          t.Union([
            t.Literal("pbApproval"),
            t.Literal("privacyImpactAssessment"),
            t.Literal("dpoDesignated"),
          ])
        ),
        readinessValue: t.Optional(t.Boolean()),
        thresholdCount: t.Optional(t.Number()),
        thresholdDays: t.Optional(t.Number()),
        runBackup: t.Optional(t.Boolean()),
      }),
    }
  )

  // Client-triggered audit events (VIEW_RECORD, VIEW_SENSITIVE, PRINT_EXTRACT, EXPORT_CSV, ACCESS_DENIED)
  .post(
    "/audit",
    async ({ body, set }) => {
      const resolved = await resolveAuthContext();
      if (!resolved.ok) {
        set.status = resolved.status;
        return { ok: false, error: resolved.message };
      }
      const audit = await writeAuditLog({
        actor: resolved.profile.fullName,
        actorId: resolved.profile.userId,
        role: resolved.profile.role,
        action: body.action as AuditLogEntry["action"],
        entityId: body.entityId,
        details: body.details,
      });
      return { ok: true, audit };
    },
    {
      body: t.Object({
        action: t.String(),
        entityId: t.String(),
        details: t.String(),
      }),
    }
  )

  // Staff management: Captain-only list
  .get("/staff", async ({ set }) => {
    const authz = await requireCapability("admin", "GET /api/staff");
    if (!authz.ok) {
      set.status = authz.status;
      return { ok: false, error: authz.error };
    }
    const rows = await db
      .select()
      .from(schema.staffProfiles)
      .orderBy(schema.staffProfiles.role, schema.staffProfiles.fullName);
    return { ok: true, staff: rows.map(serializeStaffProfile) };
  })

  // Staff management: Captain-only create new staff account in Neon Auth + staff_profiles
  .post(
    "/staff",
    async ({ body, request, set }) => {
      const authz = await requireCapability("admin", "POST /api/staff");
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile: captain } = authz;

      const email = body.email.trim().toLowerCase();
      const fullName = body.fullName.trim();
      const password = body.password;
      const role = body.role as UserRole;

      if (!email || !fullName || password.length < 8) {
        set.status = 400;
        return { ok: false, error: "Full name, valid email, and password (8+ chars) are required." };
      }

      const authBaseUrl = process.env.NEON_AUTH_BASE_URL;
      if (!authBaseUrl) {
        set.status = 500;
        return { ok: false, error: "NEON_AUTH_BASE_URL is not configured." };
      }

      // Check if user already exists in neon_auth.user
      const sql = neon(process.env.DATABASE_URL!);
      const existingAuth = (await sql`
        SELECT id FROM neon_auth."user" WHERE lower(email) = lower(${email}) LIMIT 1
      `) as Array<{ id: string }>;

      let userId: string;
      if (existingAuth[0]?.id) {
        userId = existingAuth[0].id;
      } else {
        const origin = new URL(request.url).origin;
        const signUpRes = await fetch(`${authBaseUrl.replace(/\/$/, "")}/sign-up/email`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: origin,
          },
          body: JSON.stringify({ email, password, name: fullName }),
        });

        if (!signUpRes.ok) {
          const errText = await signUpRes.text();
          set.status = 400;
          return { ok: false, error: `Could not create auth account: ${errText}` };
        }
        const created = (await signUpRes.json()) as { user?: { id: string } };
        if (!created.user?.id) {
          set.status = 500;
          return { ok: false, error: "Auth provider did not return a user ID." };
        }
        userId = created.user.id;
      }

      const [inserted] = await db
        .insert(schema.staffProfiles)
        .values({
          userId,
          email,
          fullName,
          role,
          isActive: true,
          createdBy: captain.fullName,
        })
        .onConflictDoUpdate({
          target: schema.staffProfiles.userId,
          set: { fullName, role, isActive: true, updatedAt: new Date() },
        })
        .returning();

      const audit = await writeAuditLog({
        actor: captain.fullName,
        actorId: captain.userId,
        role: captain.role,
        action: "USER_CREATED",
        entityId: email,
        details: `Provisioned staff account for ${fullName} (${email}) with role ${role}.`,
      });

      return { ok: true, staff: serializeStaffProfile(inserted), audit };
    },
    {
      body: t.Object({
        email: t.String(),
        fullName: t.String(),
        password: t.String(),
        role: t.Union([
          t.Literal("desk_officer"),
          t.Literal("lupon"),
          t.Literal("bantay_bayan"),
          t.Literal("captain"),
        ]),
      }),
    }
  )

  // Staff management: Captain-only update role / active status
  .patch(
    "/staff/:userId",
    async ({ params, body, set }) => {
      const authz = await requireCapability("admin", `PATCH /api/staff/${params.userId}`);
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile: captain } = authz;

      if (params.userId === captain.userId) {
        if (body.isActive === false) {
          set.status = 400;
          return { ok: false, error: "You cannot deactivate your own Captain account." };
        }
        if (body.role && body.role !== "captain") {
          set.status = 400;
          return { ok: false, error: "You cannot demote your own Captain account." };
        }
      }

      const existing = await db
        .select()
        .from(schema.staffProfiles)
        .where(eq(schema.staffProfiles.userId, params.userId))
        .limit(1);
      if (!existing[0]) {
        set.status = 404;
        return { ok: false, error: "Staff profile not found." };
      }

      const [updated] = await db
        .update(schema.staffProfiles)
        .set({
          ...(body.role ? { role: body.role as UserRole } : {}),
          ...(body.fullName ? { fullName: body.fullName.trim() } : {}),
          ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.staffProfiles.userId, params.userId))
        .returning();

      const action: AuditLogEntry["action"] =
        body.isActive === false ? "USER_DEACTIVATED" : "USER_UPDATED";
      const audit = await writeAuditLog({
        actor: captain.fullName,
        actorId: captain.userId,
        role: captain.role,
        action,
        entityId: updated.email,
        details:
          body.isActive === false
            ? `Deactivated staff account ${updated.fullName} (${updated.email}).`
            : `Updated staff account ${updated.fullName} (${updated.email}) — role: ${updated.role}, active: ${updated.isActive}.`,
      });

      return { ok: true, staff: serializeStaffProfile(updated), audit };
    },
    {
      body: t.Object({
        role: t.Optional(
          t.Union([
            t.Literal("desk_officer"),
            t.Literal("lupon"),
            t.Literal("bantay_bayan"),
            t.Literal("captain"),
          ])
        ),
        fullName: t.Optional(t.String()),
        isActive: t.Optional(t.Boolean()),
      }),
    }
  )

  // Staff management: Captain-only reset staff password (for locked-out employees)
  .post(
    "/staff/:userId/reset-password",
    async ({ params, body, set }) => {
      const authz = await requireCapability(
        "admin",
        `POST /api/staff/${params.userId}/reset-password`
      );
      if (!authz.ok) {
        set.status = authz.status;
        return { ok: false, error: authz.error };
      }
      const { profile: captain } = authz;

      const newPassword = body.newPassword ?? "";
      if (newPassword.length < 8) {
        set.status = 400;
        return { ok: false, error: "Temporary password must be at least 8 characters." };
      }

      const existing = await db
        .select()
        .from(schema.staffProfiles)
        .where(eq(schema.staffProfiles.userId, params.userId))
        .limit(1);
      const target = existing[0];
      if (!target) {
        set.status = 404;
        return { ok: false, error: "Staff account not found." };
      }

      const salt = crypto.randomBytes(16).toString("hex");
      const key = crypto
        .scryptSync(newPassword.normalize("NFKC"), salt, 64, {
          N: 16384,
          r: 16,
          p: 1,
          maxmem: 128 * 16384 * 16 * 2,
        })
        .toString("hex");
      const passwordHash = `${salt}:${key}`;

      const sql = neon(process.env.DATABASE_URL!);
      const updatedAccounts = (await sql`
        UPDATE neon_auth.account
        SET password = ${passwordHash}, "updatedAt" = NOW()
        WHERE "userId" = ${target.userId} AND "providerId" = 'credential'
        RETURNING id
      `) as Array<{ id: string }>;

      if (updatedAccounts.length === 0) {
        set.status = 404;
        return { ok: false, error: "No password login found for this staff account." };
      }

      // Revoke existing sessions so the staff member signs in fresh with the temporary password
      await sql`DELETE FROM neon_auth.session WHERE "userId" = ${target.userId}`;

      const audit = await writeAuditLog({
        actor: captain.fullName,
        actorId: captain.userId,
        role: captain.role,
        action: "PASSWORD_CHANGED",
        entityId: target.email,
        details: `Barangay Captain reset password for ${target.fullName} (${target.email}) and signed out active sessions.`,
      });

      return { ok: true, audit };
    },
    {
      body: t.Object({
        newPassword: t.String(),
      }),
    }
  );

export type BiisApiApp = typeof app;
