export type UserRole = "desk_officer" | "lupon" | "bantay_bayan" | "captain";

export type TriageTrack =
  | "Bantay Bayan"
  | "Lupon"
  | "Police"
  | "PNP Endorsement"
  | "External Referral";

export type CaseStatus =
  | "Draft"
  | "Pending"
  | "Referred"
  | "Resolved"
  | "Withdrawn"
  | "Voided"
  | "Discarded";

export const ALL_CASE_STATUSES: readonly CaseStatus[] = [
  "Draft",
  "Pending",
  "Referred",
  "Resolved",
  "Withdrawn",
  "Voided",
  "Discarded",
] as const;

export const INACTIVE_CASE_STATUSES: readonly CaseStatus[] = [
  "Draft",
  "Voided",
  "Discarded",
] as const;

export function isInactiveCaseStatus(status: CaseStatus): boolean {
  return status === "Draft" || status === "Voided" || status === "Discarded";
}

export function normalizeLegacyCaseStatus(
  rawStatus: string,
  rawTriageTrack?: string | null,
  rawReferredTo?: string | null
): { status: CaseStatus; referredTo?: string } {
  const existingRef = rawReferredTo?.trim() || undefined;
  switch (rawStatus) {
    case "Draft":
    case "Pending":
    case "Referred":
    case "Resolved":
    case "Withdrawn":
    case "Voided":
    case "Discarded":
      return {
        status: rawStatus,
        referredTo:
          rawStatus === "Referred"
            ? existingRef ||
              (rawTriageTrack === "PNP Endorsement"
                ? "Police"
                : rawTriageTrack || undefined)
            : existingRef,
      };
    case "Active":
      return { status: "Pending", referredTo: existingRef };
    case "Under Mediation":
      return { status: "Referred", referredTo: existingRef || "Lupon" };
    case "Endorsed to PNP":
      return { status: "Referred", referredTo: "Police" };
    case "Referred External":
      return { status: "Referred", referredTo: existingRef || "External Referral" };
    case "Settled":
    case "CFA Issued":
    case "Closed":
      return { status: "Resolved", referredTo: existingRef };
    default:
      return { status: "Pending", referredTo: existingRef };
  }
}

export interface CaseUpdate {
  id: string;
  timestamp: string;
  author: string;
  authorRole: UserRole;
  updateType:
    | "status_change"
    | "lupon_hearing"
    | "endorsement"
    | "addendum"
    | "supplementary_info"
    | "admin_void";
  notes: string;
}

export type VerificationStatus = "Pending Verification" | "Verified";

/**
 * Structured address (R07: controlled lists for locations).
 * `street` is a listed street/area, "Outside Barangay Malamig", or, when `streetOther` is true,
 * a typed street name that is not in the controlled list.
 */
export interface AddressParts {
  street: string;
  streetOther?: boolean;
  houseUnit: string;
  barangay: string;
  city: string;
}

/** Append-only record of a status, track or referral change. */
export interface StatusHistoryItem {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  kind: "status" | "track" | "referral";
  from: string;
  to: string;
  referredTo?: string;
  reason: string;
}

/** Append-only correction to a locked entry. The previous value is always kept. */
export interface CorrectionRecord {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  field: string;
  fieldLabel: string;
  previousValue: string;
  newValue: string;
  reason: string;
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
  /** Neon Object Storage key inside the private `blotter-scans` bucket. */
  scanObjectKey?: string;
  verificationStatus: VerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  statusHistory?: StatusHistoryItem[];
  corrections?: CorrectionRecord[];
  correctionRequests?: CorrectionRequest[];
  confirmations?: BlotterConfirmation[];
  supplementaryInfo?: SupplementaryInfoItem[];
  /** Structured address parts. Absent on older records, which keep their full address string. */
  complainantAddressParts?: AddressParts;
  respondentAddressParts?: AddressParts;
  placeOfIncidentParts?: AddressParts;
  /** True when a street was typed as "Other (specify)" and needs a person's review. */
  addressNeedsReview?: boolean;
  isLocked: boolean;
  lockedAt?: string;
  encodedBy: string;
  updates: CaseUpdate[];
}

export type CorrectionRequestType = "Correction" | "Voiding";
export type CorrectionRequestStatus = "Pending" | "Approved" | "Rejected";

export interface CorrectionRequest {
  id: string;
  entryId: string;
  entryNo?: string;
  requestType: CorrectionRequestType;
  field?: string;
  fieldLabel?: string;
  reason: string;
  previousValue: string;
  proposedValue: string;
  requestedBy: string;
  requestedByRole: UserRole;
  requestStatus: CorrectionRequestStatus;
  reviewedBy?: string;
  reviewNotes?: string;
  requestedAt: string;
  reviewedAt?: string;
}

export type ConfirmationResult = "Confirmed" | "For Correction" | "Discarded";

export interface BlotterConfirmation {
  id: string;
  entryId: string;
  result: ConfirmationResult;
  confirmedBy: string;
  assistedBy: string;
  assistedByRole: UserRole;
  notes?: string;
  confirmedAt: string;
}

export interface SupplementaryInfoItem {
  id: string;
  entryId: string;
  content: string;
  addedBy: string;
  addedByRole: UserRole;
  dateAdded: string;
}

export interface RecordMatchItem {
  id: string;
  sourceEntryId?: string;
  matchedEntryId: string;
  personMatch: "same_person" | "different_person";
  incidentMatch: "same_incident" | "different_incident";
  verifiedBy: string;
  verifiedByRole: UserRole;
  verifiedAt: string;
  notes?: string;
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
    | "VIEW_RECORD"
    | "VIEW_SENSITIVE"
    | "ACCESS_DENIED"
    | "VERIFY_ENTRY"
    | "UPDATE_READINESS"
    | "SETTINGS_CHANGE"
    | "EXPORT_CSV"
    | "CORRECTION"
    | "BACKUP_RUN"
    | "THRESHOLD_CHANGE"
    | "LOGIN_SUCCESS"
    | "LOGIN_FAILED"
    | "LOGOUT"
    | "USER_CREATED"
    | "USER_UPDATED"
    | "USER_DEACTIVATED"
    | "PASSWORD_CHANGED"
    | "SNAPSHOT_EXPORT"
    | "ADD_SUPPLEMENTARY"
    | "CONFIRM_ADDRESS"
    | "CREATE_DRAFT"
    | "CONFIRM_ENTRY"
    | "DISCARD_DRAFT"
    | "REQUEST_CORRECTION"
    | "REQUEST_VOID"
    | "REVIEW_REQUEST"
    | "VERIFY_MATCH";
  entityId: string;
  details: string;
}

export interface StaffProfile {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReadinessChecklist {
  pbApproval: boolean;
  privacyImpactAssessment: boolean;
  dpoDesignated: boolean;
}

/** Rule-based threshold: N or more incidents in the same zone within D days. */
export interface ThresholdRule {
  count: number;
  days: number;
}

export interface SystemSettings {
  heatmapEnabled: boolean;
  ocrEnabled: boolean;
  readiness: ReadinessChecklist;
  threshold: ThresholdRule;
  /** Mock timestamp of the last (simulated) backup. */
  lastBackupAt: string;
}

export interface PotentialMatch {
  entry: BlotterEntry;
  score: number;
  matchedField: "Respondent" | "Complainant";
}
