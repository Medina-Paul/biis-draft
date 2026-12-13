/** Fields the Barangay Captain may correct on a locked entry (reason required, history kept). */
export const CORRECTABLE_FIELDS = {
  natureOfComplaint: "Nature of complaint (category)",
  locationZone: "Location zone",
  placeOfIncident: "Place of incident",
  statementOfComplaint: "Statement of complaint",
  complainantName: "Complainant's name",
  respondentName: "Respondent's name",
} as const;

export type CorrectableField = keyof typeof CORRECTABLE_FIELDS;
