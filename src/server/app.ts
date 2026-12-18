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
  type BlotterEntry,
  type CaseStatus,
  type CaseUpdate,
  type ReadinessChecklist,
  type StatusHistoryItem,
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
    updates: [],
    statusHistory: [],
    corrections: [],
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

export const app = new Elysia({ prefix: "/api" })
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
    const resolved = await resolveAuthContext();
    if (!resolved.ok) {
      set.status = resolved.status;
      return { ok: false, code: resolved.code, error: resolved.message };
    }

    const { profile } = resolved;
    const isAdmin = can(profile.role, "admin");

    const [rawEntries, settings, auditRows, staffRows] = await Promise.all([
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
    ]);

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
      ? `BIIS-Malamig-Summary-${query.month}.csv`
      : "BIIS-Malamig-Filtered-Registry.csv";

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

    const filename = `BIIS-Malamig-Snapshot-${exportedAt.slice(0, 10)}.json`;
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

      const entryNo = await getNextEntryNumberFromDb();
      const id = entryNo.toLowerCase();
      const nowIso = new Date().toISOString();
      const normalizedLogbookRef = body.logbookRef.trim() || `Book 2, p. ${entryNo.slice(-2)}`;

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
            error: `Logbook reference "${normalizedLogbookRef}" is already used by ${dupRows[0].entryNo}. Check the page number or open ${dupRows[0].entryNo} to add Supplementary Info.`,
          };
        }
      }
      const locationZone = body.withinJurisdiction
        ? body.locationZone
        : "Outside Barangay Malamig";
      const coords = getZoneCoords(locationZone, entryNo);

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
      const status = body.status as CaseStatus;

      await db.insert(schema.blotterEntries).values({
        id,
        entryNo,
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
        id: `${entryNo}-u1`,
        timestamp: nowIso,
        author: profile.fullName,
        authorRole: profile.role,
        updateType: "status_change",
        notes: `Encoded via ${
          sourceMode === "ocr_assisted"
            ? verificationStatus === "Verified"
              ? "OCR-assisted extraction (verified against the paper form)"
              : "OCR-assisted extraction (PENDING VERIFICATION)"
            : "direct 1:1 manual intake"
        } (${body.logbookRef || "Physical Form"}) and triaged to ${triageTrack}.`,
      };

      await db.insert(schema.caseUpdates).values({
        ...initialUpdate,
        entryId: id,
      });

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: sourceMode === "ocr_assisted" ? "OCR_EXTRACT" : "CREATE_ENTRY",
        entityId: entryNo,
        details: `Created blotter ${entryNo} (${body.natureOfComplaint}) — Triaged to ${triageTrack}. Record state: ${verificationStatus}.`,
      });

      const created: BlotterEntry = {
        id,
        entryNo,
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
      entityId: target.entryNo,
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
      entityId: target.entryNo,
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
      entityId: target.entryNo,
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

      if (body.newTrack && profile.role !== "captain") {
        set.status = 403;
        return { ok: false, error: "Only the Barangay Captain may change triage track." };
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
        entityId: target.entryNo,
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
      if (target.status === "Voided" || target.status === "Discarded") {
        set.status = 400;
        return { ok: false, error: "Cannot add supplementary info to a voided or discarded record." };
      }

      const nowIso = new Date().toISOString();
      const update: CaseUpdate = {
        id: `${target.entryNo}-supp-${Date.now()}`,
        timestamp: nowIso,
        author: profile.fullName,
        authorRole: profile.role,
        updateType: "supplementary_info",
        notes: trimmedNotes,
      };
      await db.insert(schema.caseUpdates).values({ ...update, entryId: target.id });

      const audit = await writeAuditLog({
        actor: profile.fullName,
        actorId: profile.userId,
        role: profile.role,
        action: "ADD_SUPPLEMENTARY",
        entityId: target.entryNo,
        details: `Added supplementary info to ${target.entryNo}: ${trimmedNotes.slice(0, 140)}`,
      });

      return { ok: true, update, audit };
    },
    {
      body: t.Object({
        notes: t.String(),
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
        const coords = getZoneCoords(trimmedValue, target.entryNo);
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
        entityId: target.entryNo,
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
        entityId: target.entryNo,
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
