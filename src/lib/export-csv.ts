import type { BlotterEntry } from "./types";
import { maskAge, maskContact, maskEntryAddress } from "./privacy";

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports blotter rows with sensitive fields masked (contact numbers, addresses, ages).
 * Callers must be Captain-only and write an audit entry per export.
 */
export function downloadBlotterCsv(entries: BlotterEntry[], filename: string) {
  const headers = [
    "Entry_No",
    "Logbook_Ref",
    "Date_Filed",
    "Complainant_Name",
    "Age",
    "Sex",
    "Civil_Status",
    "Complainant_Address",
    "Complainant_Contact",
    "Respondent_Name",
    "Respondent_Address",
    "Respondent_Contact",
    "Incident_Date",
    "Incident_Time",
    "Place_of_Incident",
    "Location_Zone",
    "Nature_of_Complaint",
    "Statement_of_Complaint",
    "Within_Jurisdiction",
    "Referred_To",
    "Status",
  ];

  const rows = entries.map((e) =>
    [
      e.entryNo,
      e.logbookRef,
      e.dateFiled,
      e.complainantName,
      maskAge(e.age),
      e.sex,
      e.civilStatus,
      maskEntryAddress(e.complainantAddressParts, e.complainantAddress),
      maskContact(e.complainantContact),
      e.respondentName,
      e.respondentAddress ? maskEntryAddress(e.respondentAddressParts, e.respondentAddress) : "",
      maskContact(e.respondentContact),
      e.incidentDate,
      e.incidentTime,
      e.placeOfIncident,
      e.locationZone,
      e.natureOfComplaint,
      e.statementOfComplaint,
      e.withinJurisdiction ? "TRUE" : "FALSE",
      e.referredTo || e.triageTrack,
      e.status,
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  const csv = [headers.join(","), ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
