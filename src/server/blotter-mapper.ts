import { asc, desc, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  normalizeLegacyCaseStatus,
  type BlotterEntry,
  type CaseUpdate,
  type CorrectionRecord,
  type StatusHistoryItem,
  type UserRole,
} from "@/lib/types";
import { canViewCase } from "@/lib/permissions";
import { getBlotterScanUrl } from "./storage";

export async function fetchAllBlotterEntries(role?: UserRole): Promise<BlotterEntry[]> {
  const allRows = await db
    .select()
    .from(schema.blotterEntries)
    .orderBy(desc(schema.blotterEntries.entryNo));

  const rows =
    role === "lupon"
      ? allRows.filter((r) => {
          const norm = normalizeLegacyCaseStatus(r.status, r.triageTrack, r.referredTo);
          return canViewCase("lupon", norm.status, norm.referredTo, r.triageTrack);
        })
      : allRows;

  if (rows.length === 0) return [];

  const entryIds = rows.map((r) => r.id);

  const [updatesRows, historyRows, correctionRows] = await Promise.all([
    db
      .select()
      .from(schema.caseUpdates)
      .where(inArray(schema.caseUpdates.entryId, entryIds))
      .orderBy(asc(schema.caseUpdates.timestamp)),
    db
      .select()
      .from(schema.statusHistory)
      .where(inArray(schema.statusHistory.entryId, entryIds))
      .orderBy(asc(schema.statusHistory.timestamp)),
    db
      .select()
      .from(schema.correctionRecords)
      .where(inArray(schema.correctionRecords.entryId, entryIds))
      .orderBy(asc(schema.correctionRecords.timestamp)),
  ]);

  const updatesByEntry = new Map<string, CaseUpdate[]>();
  for (const u of updatesRows) {
    const list = updatesByEntry.get(u.entryId) ?? [];
    list.push({
      id: u.id,
      timestamp: u.timestamp,
      author: u.author,
      authorRole: u.authorRole,
      updateType: u.updateType,
      notes: u.notes,
    });
    updatesByEntry.set(u.entryId, list);
  }

  const historyByEntry = new Map<string, StatusHistoryItem[]>();
  for (const h of historyRows) {
    const list = historyByEntry.get(h.entryId) ?? [];
    list.push({
      id: h.id,
      timestamp: h.timestamp,
      actor: h.actor,
      role: h.role,
      kind: h.kind,
      from: h.fromValue,
      to: h.toValue,
      referredTo: h.referredTo ?? undefined,
      reason: h.reason,
    });
    historyByEntry.set(h.entryId, list);
  }

  const correctionsByEntry = new Map<string, CorrectionRecord[]>();
  for (const c of correctionRows) {
    const list = correctionsByEntry.get(c.entryId) ?? [];
    list.push({
      id: c.id,
      timestamp: c.timestamp,
      actor: c.actor,
      role: c.role,
      field: c.field,
      fieldLabel: c.fieldLabel,
      previousValue: c.previousValue,
      newValue: c.newValue,
      reason: c.reason,
    });
    correctionsByEntry.set(c.entryId, list);
  }

  return Promise.all(
    rows.map(async (r) => {
      const scanUrl = r.scanObjectKey
        ? (await getBlotterScanUrl(r.scanObjectKey)) ?? r.scanImageDataUrl ?? undefined
        : r.scanImageDataUrl ?? undefined;

      const normalized = normalizeLegacyCaseStatus(r.status, r.triageTrack, r.referredTo);

      return {
        id: r.id,
        entryNo: r.entryNo,
        logbookRef: r.logbookRef,
        dateFiled: r.dateFiled,
        complainantName: r.complainantName,
        age: r.age,
        sex: r.sex,
        civilStatus: r.civilStatus,
        complainantAddress: r.complainantAddress,
        complainantContact: r.complainantContact,
        respondentName: r.respondentName,
        isUnidentified: r.isUnidentified,
        respondentAddress: r.respondentAddress,
        respondentContact: r.respondentContact,
        respondentIsResident: r.respondentIsResident,
        incidentDate: r.incidentDate,
        incidentTime: r.incidentTime,
        placeOfIncident: r.placeOfIncident,
        locationZone: r.locationZone,
        lat: r.lat,
        lng: r.lng,
        natureOfComplaint: r.natureOfComplaint,
        statementOfComplaint: r.statementOfComplaint,
        withinJurisdiction: r.withinJurisdiction,
        triageTrack: r.triageTrack,
        status: normalized.status,
        referredTo: normalized.referredTo,
        sourceMode: r.sourceMode,
        scanImageDataUrl: scanUrl,
        scanObjectKey: r.scanObjectKey ?? undefined,
        verificationStatus: r.verificationStatus,
        verifiedBy: r.verifiedBy ?? undefined,
        verifiedAt: r.verifiedAt ?? undefined,
        complainantAddressParts: r.complainantAddressParts ?? undefined,
        respondentAddressParts: r.respondentAddressParts ?? undefined,
        placeOfIncidentParts: r.placeOfIncidentParts ?? undefined,
        addressNeedsReview: r.addressNeedsReview ?? undefined,
        isLocked: r.isLocked,
        lockedAt: r.lockedAt ?? undefined,
        encodedBy: r.encodedBy,
        updates: updatesByEntry.get(r.id) ?? [],
        statusHistory: historyByEntry.get(r.id) ?? [],
        corrections: correctionsByEntry.get(r.id) ?? [],
      };
    })
  );
}

export async function getNextEntryNumberFromDb(): Promise<string> {
  const rows = await db
    .select({ entryNo: schema.blotterEntries.entryNo })
    .from(schema.blotterEntries);

  let maxNum = 0;
  for (const r of rows) {
    const m = r.entryNo.match(/(\d+)$/);
    if (m) {
      maxNum = Math.max(maxNum, Number.parseInt(m[1], 10));
    }
  }
  return `BLM-2026-${String(maxNum + 1).padStart(4, "0")}`;
}
