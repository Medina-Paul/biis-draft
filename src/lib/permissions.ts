import type { CaseStatus, UserRole } from "./types";

/**
 * Single source of truth for role-based access (SIMULATED in this prototype).
 * In production these rules are enforced server-side on authenticated accounts.
 */
export type Capability =
  | "overview_full" // names, repeat-respondent watchlist and recent records on the dashboard
  | "encode" // encode blotter + OCR assist
  | "verify" // confirm OCR-extracted records
  | "lock" // finalize and lock an original narrative
  | "registry" // blotter registry + record detail
  | "reveal" // reveal masked sensitive fields (audit-logged)
  | "update_status" // update case status / referral
  | "heatmap" // de-identified hotspot map
  | "export" // masked CSV export (audit-logged)
  | "correct" // correct a locked entry with a written reason
  | "void" // approve record voiding
  | "admin"; // admin, audit trail, settings

const PERMISSIONS: Record<Capability, UserRole[]> = {
  overview_full: ["captain"],
  encode: ["desk_officer", "captain"],
  verify: ["desk_officer", "captain"],
  lock: ["desk_officer", "captain"],
  registry: ["desk_officer", "lupon", "captain"],
  reveal: ["desk_officer", "lupon", "captain"],
  update_status: ["lupon", "captain"],
  heatmap: ["bantay_bayan", "captain"],
  export: ["captain"],
  correct: ["captain"],
  void: ["captain"],
  admin: ["captain"],
};

export function can(role: UserRole, capability: Capability): boolean {
  return PERMISSIONS[capability].includes(role);
}

/** Case statuses a Lupon Secretary may see and set. */
export const LUPON_CASE_STATUSES: CaseStatus[] = [
  "Under Mediation",
  "Settled",
  "CFA Issued",
];

/** Whether a role may open a case that currently has the given status. */
export function canViewCase(role: UserRole, status: CaseStatus): boolean {
  if (!can(role, "registry")) return false;
  if (role === "lupon") return LUPON_CASE_STATUSES.includes(status);
  return true;
}

/** Status values a role may choose when updating a case. */
export function allowedStatusChanges(role: UserRole): CaseStatus[] {
  if (role === "captain") {
    return [
      "Active",
      "Under Mediation",
      "Settled",
      "CFA Issued",
      "Endorsed to PNP",
      "Referred External",
      "Closed",
    ];
  }
  if (role === "lupon") return LUPON_CASE_STATUSES;
  return [];
}

/** Update-note types a role may append. */
export function allowedUpdateTypes(
  role: UserRole
): ("status_change" | "lupon_hearing" | "endorsement" | "addendum")[] {
  if (role === "captain") return ["lupon_hearing", "status_change", "endorsement", "addendum"];
  if (role === "lupon") return ["lupon_hearing", "status_change"];
  return [];
}

/** Capability needed to open a given route, or null when every role may open it. */
export function routeCapability(pathname: string): Capability | null {
  if (pathname === "/") return null;
  if (pathname === "/blotter/new") return "encode";
  if (pathname === "/blotter" || pathname.startsWith("/blotter/")) return "registry";
  if (pathname === "/heatmap") return "heatmap";
  if (pathname === "/admin") return "admin";
  return null;
}
