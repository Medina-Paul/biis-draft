export type UserRole = "desk_officer" | "lupon" | "bantay_bayan" | "captain";

export type TriageTrack =
  | "Bantay Bayan"
  | "Lupon"
  | "PNP Endorsement"
  | "External Referral";

export type CaseStatus =
  | "Active"
  | "Under Mediation"
  | "Settled"
  | "Endorsed to PNP"
  | "Referred External"
  | "CFA Issued"
  | "Closed"
  | "Voided";

export interface CaseUpdate {
  id: string;
  timestamp: string;
  author: string;
  authorRole: UserRole;
  updateType: "status_change" | "lupon_hearing" | "endorsement" | "addendum" | "admin_void";
  notes: string;
}

export interface BlotterEntry {
  id: string;
  entryNo: string;
  logbookRef: string;
  dateFiled: string; // YYYY-MM-DD
  complainantName: string;
  age: number | null;
  sex: string;
  civilStatus: string;
  complainantAddress: string;
  complainantContact: string;
  respondentName: string;
  isUnidentified: boolean;
  respondentAddress: string;
  respondentContact: string;
  respondentIsResident: boolean;
  incidentDate: string; // YYYY-MM-DD
  incidentTime: string; // HH:MM
  placeOfIncident: string;
  locationZone: string;
  lat: number | null;
  lng: number | null;
  natureOfComplaint: string;
  statementOfComplaint: string;
  withinJurisdiction: boolean;
  triageTrack: TriageTrack;
  status: CaseStatus;
  referredTo?: string;
  sourceMode: "manual" | "ocr_assisted";
  scanImageDataUrl?: string;
  isLocked: boolean;
  lockedAt?: string;
  encodedBy: string;
  updates: CaseUpdate[];
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  action:
    | "CREATE_ENTRY"
    | "LOCK_ENTRY"
    | "ADD_UPDATE"
    | "ADMIN_VOID"
    | "PRINT_EXTRACT"
    | "EXPORT_REPORT"
    | "OCR_EXTRACT"
    | "TOGGLE_SETTING"
    | "VIEW_RECORD";
  entityId: string;
  details: string;
}

export interface SystemSettings {
  heatmapEnabled: boolean;
  ocrEnabled: boolean;
}

export interface PotentialMatch {
  entry: BlotterEntry;
  score: number;
  matchedField: "Respondent" | "Complainant";
}
