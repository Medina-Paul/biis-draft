import { asc, desc, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  normalizeLegacyCaseStatus,
  type BlotterConfirmation,
  type BlotterEntry,
  type CaseUpdate,
  type CorrectionRecord,
  type CorrectionRequest,
  type StatusHistoryItem,
  type SupplementaryInfoItem,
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

  const [
    updatesRows,
    historyRows,
    correctionRows,
    requestRows,
    confirmationRows,
    suppRows,
  ] = await Promise.all([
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
    db
      .select()
      .from(schema.correctionRequests)
      .where(inArray(schema.correctionRequests.entryId, entryIds))
      .orderBy(desc(schema.correctionRequests.requestedAt))
      .catch(() => []),
    db
      .select()
      .from(schema.blotterConfirmations)
      .where(inArray(schema.blotterConfirmations.entryId, entryIds))
      .orderBy(asc(schema.blotterConfirmations.confirmedAt))
      .catch(() => []),
    db
      .select()
      .from(schema.supplementaryInformation)
      .where(inArray(schema.supplementaryInformation.entryId, entryIds))
      .orderBy(asc(schema.supplementaryInformation.dateAdded))
      .catch(() => []),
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

  const requestsByEntry = new Map<string, CorrectionRequest[]>();
  const entryNoById = new Map<string, string>();
  for (const r of rows) {
    entryNoById.set(r.id, r.entryNo ?? "DRAFT");
  }
  for (const req of requestRows) {
    const list = requestsByEntry.get(req.entryId) ?? [];
    list.push({
      id: req.id,
      entryId: req.entryId,
      entryNo: entryNoById.get(req.entryId),
      requestType: req.requestType,
      field: req.field ?? undefined,
      fieldLabel: req.fieldLabel ?? undefined,
      reason: req.reason,
      previousValue: req.previousValue,
      proposedValue: req.proposedValue,
      requestedBy: req.requestedBy,
      requestedByRole: req.requestedByRole,
      requestStatus: req.requestStatus,
      reviewedBy: req.reviewedBy ?? undefined,
      reviewNotes: req.reviewNotes ?? undefined,
      requestedAt: req.requestedAt,
      reviewedAt: req.reviewedAt ?? undefined,
    });
    requestsByEntry.set(req.entryId, list);
  }

  const confirmationsByEntry = new Map<string, BlotterConfirmation[]>();
  for (const conf of confirmationRows) {
    const list = confirmationsByEntry.get(conf.entryId) ?? [];
    list.push({
      id: conf.id,
      entryId: conf.entryId,
      result: conf.result,
      confirmedBy: conf.confirmedBy,
      assistedBy: conf.assistedBy,
      assistedByRole: conf.assistedByRole,
      notes: conf.notes ?? undefined,
      confirmedAt: conf.confirmedAt,
    });
    confirmationsByEntry.set(conf.entryId, list);
  }

  const suppByEntry = new Map<string, SupplementaryInfoItem[]>();
  for (const s of suppRows) {
    const list = suppByEntry.get(s.entryId) ?? [];
    list.push({
      id: s.id,
      entryId: s.entryId,
      content: s.content,
      addedBy: s.addedBy,
      addedByRole: s.addedByRole,
      dateAdded: s.dateAdded,
    });
    suppByEntry.set(s.entryId, list);
  }

  return Promise.all(
    rows.map(async (r) => {
      const scanUrl = r.scanObjectKey
        ? (await getBlotterScanUrl(r.scanObjectKey)) ?? r.scanImageDataUrl ?? undefined
        : r.scanImageDataUrl ?? undefined;

      const normalized = normalizeLegacyCaseStatus(r.status, r.triageTrack, r.referredTo);
      const displayEntryNo = r.entryNo ?? "DRAFT";

      return {
        id: r.id,
        entryNo: displayEntryNo,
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
        correctionRequests: requestsByEntry.get(r.id) ?? [],
        confirmations: confirmationsByEntry.get(r.id) ?? [],
        supplementaryInfo: suppByEntry.get(r.id) ?? [],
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
    if (!r.entryNo) continue;
    const m = r.entryNo.match(/(\d+)$/);
    if (m) {
      maxNum = Math.max(maxNum, Number.parseInt(m[1], 10));
    }
  }
  return `BLM-2026-${String(maxNum + 1).padStart(4, "0")}`;
}
