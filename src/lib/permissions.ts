import type { CaseStatus, UserRole } from "./types";

/**
 * Single source of truth for role-based access enforced on both server (Elysia) and client UI.
 */
export type Capability =
  | "overview" // access to Overview dashboard (Captain and Desk Officer)
  | "overview_full" // names, repeat-respondent watchlist and recent records on the dashboard
  | "encode" // encode blotter + OCR assist
  | "verify" // confirm OCR-extracted records
  | "lock" // finalize and lock an original narrative
  | "registry" // blotter records + record detail
  | "reveal" // reveal masked sensitive fields (audit-logged)
  | "supplementary_info" // append supplementary info to existing Pending record without new entry #
  | "update_status" // update case status / referral
  | "heatmap" // de-identified hotspot map
  | "export" // masked CSV export (audit-logged)
  | "request_correction" // submit a correction or voiding request for Captain review
  | "correct" // approve and apply a correction request (Captain only)
  | "void" // approve record voiding (Captain only)
  | "admin"; // admin, activity log, settings

const PERMISSIONS: Record<Capability, UserRole[]> = {
  overview: ["captain", "desk_officer"],
  overview_full: ["captain"],
  encode: ["desk_officer", "captain"],
  verify: ["desk_officer", "captain"],
  lock: ["desk_officer", "captain"],
  registry: ["desk_officer", "lupon", "captain"],
  reveal: ["desk_officer", "lupon", "captain"],
  supplementary_info: ["desk_officer", "captain"],
  update_status: ["desk_officer", "lupon", "captain"],
  heatmap: ["desk_officer", "bantay_bayan", "captain"],
  export: ["captain"],
  request_correction: ["desk_officer", "captain"],
  correct: ["captain"],
  void: ["captain"],
  admin: ["captain"],
};

export function can(role: UserRole, capability: Capability): boolean {
  return PERMISSIONS[capability].includes(role);
}

/** Default landing route after sign-in for each role. */
export function defaultHomeRoute(role: UserRole): string {
  if (role === "captain" || role === "desk_officer") return "/";
  if (role === "bantay_bayan") return "/heatmap";
  return "/blotter";
}

/** Case statuses a Lupon Secretary may set on a Lupon-referred case. */
export const LUPON_CASE_STATUSES: CaseStatus[] = ["Resolved", "Withdrawn"];

/** Whether a case's referral target is the Lupon Tagapamayapa. */
export function isLuponReferral(
  referredTo?: string | null,
  triageTrack?: string | null
): boolean {
  const target = (referredTo ?? "").trim().toLowerCase();
  if (target) return target === "lupon" || target.includes("lupon");
  return (triageTrack ?? "").trim().toLowerCase() === "lupon";
}

/** Whether a role may open a case with the given status and referral target. */
export function canViewCase(
  role: UserRole,
  status: CaseStatus,
  referredTo?: string | null,
  triageTrack?: string | null
): boolean {
  if (!can(role, "registry")) return false;
  if (role === "lupon") {
    return status === "Referred" && isLuponReferral(referredTo, triageTrack);
  }
  return true;
}

/** Status values a role may choose when updating a case. */
export function allowedStatusChanges(role: UserRole): CaseStatus[] {
  if (role === "captain" || role === "desk_officer") {
    return ["Draft", "Pending", "Referred", "Resolved", "Withdrawn", "Discarded"];
  }
  if (role === "lupon") return LUPON_CASE_STATUSES;
  return [];
}

/** Update-note types a role may append (supplementary info has its own dedicated panel). */
export function allowedUpdateTypes(
  role: UserRole
): ("status_change" | "lupon_hearing" | "endorsement" | "addendum")[] {
  if (role === "captain") {
    return ["lupon_hearing", "status_change", "endorsement", "addendum"];
  }
  if (role === "desk_officer") {
    return ["status_change", "endorsement", "addendum"];
  }
  if (role === "lupon") return ["lupon_hearing", "status_change"];
  return [];
}

/** Capability needed to open a given route, or null when every role may open it. */
export function routeCapability(pathname: string): Capability | null {
  if (pathname === "/") return "overview";
  if (pathname === "/blotter/new") return "encode";
  if (pathname === "/blotter" || pathname.startsWith("/blotter/")) return "registry";
  if (pathname === "/heatmap") return "heatmap";
  if (pathname === "/admin") return "admin";
  return null;
}
