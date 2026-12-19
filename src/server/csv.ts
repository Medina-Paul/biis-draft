import type { BlotterEntry } from "@/lib/types";
import { maskAge, maskContact, maskEntryAddress } from "@/lib/privacy";

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildMaskedBlotterCsv(entries: BlotterEntry[]): string {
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
    "Recorded_By",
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
      e.encodedBy,
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [headers.join(","), ...rows].join("\r\n");
}
