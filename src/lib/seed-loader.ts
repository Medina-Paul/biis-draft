import fs from "node:fs";
import path from "node:path";
import type { BlotterEntry, CaseStatus, TriageTrack } from "./types";
import { getZoneCoords } from "./malamig-zones";

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        fields.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
  }
  fields.push(current);
  return fields;
}

export function loadSeedBlotterEntries(): BlotterEntry[] {
  const csvPath = path.join(process.cwd(), "data", "dummy_blotter_data.csv");
  if (!fs.existsSync(csvPath)) {
    return [];
  }

  const raw = fs.readFileSync(csvPath, "utf-8").replace(/^\uFEFF/, "");
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const entries: BlotterEntry[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 21) continue;

    const [
      entryNo,
      logbookRef,
      dateFiled,
      complainantName,
      ageRaw,
      sex,
      civilStatus,
      complainantAddress,
      complainantContact,
      respondentName,
      respondentAddress,
      respondentContact,
      incidentDate,
      incidentTime,
      placeOfIncident,
      locationZone,
      natureOfComplaint,
      statementOfComplaint,
      withinJurisdictionRaw,
      triageTrackRaw,
      statusRaw,
    ] = cols;

    const isUnidentified = respondentName.trim().toUpperCase() === "UNKNOWN";
    const withinJurisdiction = withinJurisdictionRaw.trim().toUpperCase() === "TRUE";
    const respondentIsResident =
      !isUnidentified && respondentAddress.toLowerCase().includes("malamig");
    const coords = getZoneCoords(locationZone, entryNo);
    const status = (statusRaw.trim() || "Active") as CaseStatus;
    const triageTrack = (triageTrackRaw.trim() || "Lupon") as TriageTrack;
    const isFinalized = ["Settled", "Closed", "CFA Issued", "Endorsed to PNP", "Referred External"].includes(status);

    let referredTo: string | undefined;
    if (triageTrack === "PNP Endorsement") {
      referredTo = "PNP Mandaluyong Station";
    } else if (triageTrack === "External Referral") {
      const m = statementOfComplaint.match(/referred to ([^.;]+)/i);
      referredTo = m ? m[1].trim() : "External Barangay / Agency";
    }

    entries.push({
      id: entryNo.toLowerCase(),
      entryNo,
      logbookRef,
      dateFiled,
      complainantName,
      age: ageRaw ? Number.parseInt(ageRaw, 10) || null : null,
      sex,
      civilStatus,
      complainantAddress,
      complainantContact,
      respondentName,
      isUnidentified,
      respondentAddress,
      respondentContact,
      respondentIsResident,
      incidentDate,
      incidentTime,
      placeOfIncident,
      locationZone,
      lat: coords.lat,
      lng: coords.lng,
      natureOfComplaint,
      statementOfComplaint,
      withinJurisdiction,
      triageTrack,
      status,
      referredTo,
      sourceMode: i % 9 === 0 ? "ocr_assisted" : "manual",
      isLocked: isFinalized,
      lockedAt: isFinalized ? `${dateFiled}T16:30:00+08:00` : undefined,
      encodedBy: i % 2 === 0 ? "Desk Officer M. Reyes" : "Desk Officer A. Villanueva",
      updates: [
        {
          id: `${entryNo}-u1`,
          timestamp: `${dateFiled}T09:15:00+08:00`,
          author: i % 2 === 0 ? "Desk Officer M. Reyes" : "Desk Officer A. Villanueva",
          authorRole: "desk_officer",
          updateType: "status_change",
          notes: `Encoded from physical blotter (${logbookRef}) and triaged to ${triageTrack}.`,
        },
        ...(isFinalized
          ? [
              {
                id: `${entryNo}-u2`,
                timestamp: `${dateFiled}T16:30:00+08:00`,
                author: triageTrack === "Lupon" ? "Lupon Sec. R. Soriano" : "Desk Officer M. Reyes",
                authorRole: (triageTrack === "Lupon" ? "lupon" : "desk_officer") as "lupon" | "desk_officer",
                updateType: (triageTrack === "PNP Endorsement" || triageTrack === "External Referral"
                  ? "endorsement"
                  : "lupon_hearing") as "endorsement" | "lupon_hearing",
                notes:
                  status === "CFA Issued"
                    ? "Three Lupon mediation hearings completed without settlement. Certificate to File Action issued."
                    : status === "Endorsed to PNP"
                    ? "Official blotter extract printed and endorsed to PNP Mandaluyong Station."
                    : status === "Referred External"
                    ? `Referral slip issued directing complainant to ${referredTo ?? "proper barangay"}.`
                    : `Case marked as ${status} and original blotter narrative locked.`,
              },
            ]
          : []),
      ],
    });
  }

  return entries.sort((a, b) => b.entryNo.localeCompare(a.entryNo));
}
