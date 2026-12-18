"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Search,
  Shield,
  UserPlus,
  X,
} from "lucide-react";
import { ROLE_META, useBiis } from "@/components/BiisProvider";
import {
  AdminCard,
  formatAuditTimestamp,
  getAuditActionMeta,
  InfoBar,
  ToggleSwitch,
} from "@/components/AdminPrimitives";
import { assessDataQuality, PROVISIONAL_THRESHOLD_PERCENT } from "@/lib/analytics";
import { can, type Capability } from "@/lib/permissions";
import type { StaffProfile, UserRole } from "@/lib/types";

type AdminTab = "staff" | "requests" | "activity" | "data" | "settings";

const PERMISSION_ROWS: { label: string; cap: Capability }[] = [
  { label: "Overview dashboard", cap: "overview" },
  { label: "Encode blotter & OCR", cap: "encode" },
  { label: "Verify OCR records", cap: "verify" },
  { label: "Blotter records & details", cap: "registry" },
  { label: "Add supplementary info", cap: "supplementary_info" },
  { label: "Reveal masked contacts", cap: "reveal" },
  { label: "Update case status", cap: "update_status" },
  { label: "Hotspot map", cap: "heatmap" },
  { label: "Export masked CSV", cap: "export" },
  { label: "Request correction / void", cap: "request_correction" },
  { label: "Approve corrections", cap: "correct" },
  { label: "Approve voiding", cap: "void" },
  { label: "Admin & activity log", cap: "admin" },
];

const PAGE_SIZE = 25;

function humanizeLogDetails(text: string): string {
  return text
    .replace(/\bdesk_officer\b/g, "Desk Officer")
    .replace(/\bbantay_bayan\b/g, "Bantay Bayan (Barangay Tanod)")
    .replace(/\blupon\b/g, "Lupon")
    .replace(/\bcaptain\b/g, "Barangay Captain");
}

export default function AdminAuditPage() {
  const {
    settings,
    toggleSetting,
    auditLogs,
    correctionRequests,
    reviewCorrectionRequest,
    activeRole,
    currentUser,
    staff,
    createStaff,
    updateStaff,
    resetStaffPassword,
    entries,
    verifiedEntries,
    setThreshold,
    refreshWorkspace,
  } = useBiis();

  const isCaptain = activeRole === "captain";
  const [activeTab, setActiveTab] = useState<AdminTab>("staff");

  // Staff modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>("desk_officer");
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffSuccess, setStaffSuccess] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState<StaffProfile | null>(null);
  const [resetTarget, setResetTarget] = useState<StaffProfile | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState("");
  const [showResetPw, setShowResetPw] = useState(false);
  const [resetSaving, setResetSaving] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Activity Log state
  const [actionFilter, setActionFilter] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);

  // Data Quality + high-activity rule (moved from Overview; same Captain-only access).
  const canSeeReviewList = can(activeRole, "overview_full");
  const canEditThreshold = can(activeRole, "admin");
  const quality = useMemo(() => assessDataQuality(verifiedEntries), [verifiedEntries]);
  const [ruleCount, setRuleCount] = useState(String(settings.threshold.count));
  const [ruleDays, setRuleDays] = useState(String(settings.threshold.days));

  const handleSaveThreshold = () => {
    const count = Number.parseInt(ruleCount, 10);
    const days = Number.parseInt(ruleDays, 10);
    if (Number.isNaN(count) || Number.isNaN(days)) return;
    setThreshold(count, days);
    setRuleCount(String(Math.min(50, Math.max(1, count))));
    setRuleDays(String(Math.min(365, Math.max(1, days))));
  };

  const entryLinkMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) map.set(e.entryNo, e.id);
    return map;
  }, [entries]);

  const auditActions = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.action))).sort(),
    [auditLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = auditLogs.filter((log) => {
      if (actionFilter !== "ALL" && log.action !== actionFilter) return false;
      if (roleFilter !== "ALL" && log.role !== roleFilter) return false;
      if (!q) return true;
      const actionLabel = getAuditActionMeta(log.action).label.toLowerCase();
      return (
        log.actor.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        actionLabel.includes(q)
      );
    });
    return sortOrder === "newest" ? matched : [...matched].reverse();
  }, [auditLogs, actionFilter, roleFilter, search, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedLogs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredLogs.slice(start, start + PAGE_SIZE);
  }, [filteredLogs, safePage]);

  const lastBackupLabel = new Date(settings.lastBackupAt).toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError(null);
    setStaffSuccess(null);
    setStaffSaving(true);
    const res = await createStaff({
      fullName: newFullName,
      email: newEmail,
      password: newPassword,
      role: newRole,
    });
    setStaffSaving(false);
    if (!res.ok) {
      setStaffError(res.error ?? "Failed to add staff member.");
      return;
    }
    setStaffSuccess(`Added ${newFullName} (${ROLE_META[newRole].label}).`);
    setNewFullName("");
    setNewEmail("");
    setNewPassword("");
    setNewRole("desk_officer");
    setShowAddModal(false);
  };

  const handleToggleActive = async (member: StaffProfile, nextActive: boolean) => {
    setStaffError(null);
    setStaffSuccess(null);
    setUpdatingId(member.userId);
    const res = await updateStaff(member.userId, { isActive: nextActive });
    setUpdatingId(null);
    if (!res.ok) {
      setStaffError(res.error ?? "Could not update account status.");
      return;
    }
    setStaffSuccess(
      nextActive
        ? `Reactivated ${member.fullName}.`
        : `Deactivated ${member.fullName}.`
    );
    setConfirmDeactivate(null);
  };

  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewNoteMap, setReviewNoteMap] = useState<Record<string, string>>({});
  const pendingRequestsCount = useMemo(
    () => correctionRequests.filter((r) => r.requestStatus === "Pending").length,
    [correctionRequests]
  );

  const handleReviewRequest = async (reqId: string, decision: "Approved" | "Rejected") => {
    setReviewingId(reqId);
    await reviewCorrectionRequest(reqId, decision, reviewNoteMap[reqId] ?? "");
    setReviewingId(null);
  };

  const tabs: { id: AdminTab; label: string; count?: number }[] = [
    { id: "staff", label: "Staff", count: staff.length },
    { id: "requests", label: "Requests", count: pendingRequestsCount },
    { id: "activity", label: "Activity Log", count: auditLogs.length },
    { id: "data", label: "Data & Rules" },
    { id: "settings", label: "Settings & Backup" },
  ];

  return (
    <div className="w-full space-y-5">
      {/* Clean Header + Inline 3-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-brand-navy">Administration</h1>
          <p className="text-xs text-brand-muted mt-0.5">
            Manage staff accounts, activity logs, and system settings.
          </p>
        </div>

        <nav
          aria-label="Administration sections"
          className="inline-flex items-center gap-1 bg-white border border-brand-rule rounded-lg p-1 self-start sm:self-auto"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? "bg-brand-navy text-white"
                    : "text-brand-muted hover:text-brand-navy hover:bg-slate-100"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums leading-none ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* TAB 1b: PENDING CORRECTION & VOIDING REQUESTS (Group 3) */}
      {activeTab === "requests" && (
        <AdminCard
          title="Correction & Voiding Requests"
          noBodyPadding
        >
          {correctionRequests.length === 0 ? (
            <div className="p-8 text-center text-xs text-brand-muted">
              No correction or voiding requests have been submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-brand-rule/80">
              {correctionRequests.map((req) => {
                const isPending = req.requestStatus === "Pending";
                const busy = reviewingId === req.id;
                return (
                  <div key={req.id} className="p-5 flex flex-col gap-3 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            req.requestType === "Voiding"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-blue-50 text-blue-700"
                          }`}
                        >
                          {req.requestType}
                        </span>
                        <Link
                          href={`/blotter/${req.entryId}`}
                          className="text-xs font-bold text-brand-navy hover:text-brand-royal underline"
                        >
                          {req.entryNo || req.entryId}
                        </Link>
                        {req.fieldLabel && (
                          <span className="text-xs text-brand-muted">· {req.fieldLabel}</span>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          req.requestStatus === "Pending"
                            ? "bg-amber-50 text-amber-800"
                            : req.requestStatus === "Approved"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {req.requestStatus}
                      </span>
                    </div>

                    <div className="text-xs text-brand-navy space-y-1">
                      <p>
                        <span className="text-brand-muted">Change:</span>{" "}
                        <span className="line-through text-brand-muted">{req.previousValue || "—"}</span>{" "}
                        → <span className="font-semibold">{req.proposedValue}</span>
                      </p>
                      <p>
                        <span className="text-brand-muted">Reason:</span> {req.reason}
                      </p>
                      <p className="text-[11px] text-brand-muted">
                        Requested by <strong className="text-brand-navy">{req.requestedBy}</strong> ({ROLE_META[req.requestedByRole].label}) on{" "}
                        {formatAuditTimestamp(req.requestedAt).full}
                        {req.reviewedBy && req.reviewedAt && (
                          <> · Reviewed by <strong className="text-brand-navy">{req.reviewedBy}</strong> on {formatAuditTimestamp(req.reviewedAt).full}</>
                        )}
                      </p>
                    </div>

                    {isPending && isCaptain && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={reviewNoteMap[req.id] ?? ""}
                          onChange={(e) =>
                            setReviewNoteMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          placeholder="Optional Captain review note..."
                          className="flex-1 min-w-[200px] h-8 px-2.5 rounded-md border border-brand-rule text-xs text-brand-navy focus:outline-none focus:border-brand-royal"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReviewRequest(req.id, "Approved")}
                          className="h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {busy ? "Saving..." : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReviewRequest(req.id, "Rejected")}
                          className="h-8 px-3 rounded-md bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </AdminCard>
      )}

      {/* TAB 1: STAFF */}
      {activeTab === "staff" && (
        <AdminCard
          title="Staff Accounts"
          noBodyPadding
          rightSlot={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPermissionsModal(true)}
                className="h-9 px-3 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-brand-navy text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5 text-brand-muted" />
                Role Permissions
              </button>
              {isCaptain && (
                <button
                  type="button"
                  onClick={() => {
                    setStaffError(null);
                    setShowAddModal(true);
                  }}
                  className="h-9 px-3.5 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add Staff
                </button>
              )}
            </div>
          }
        >
          {(staffError || staffSuccess) && (
            <div className="px-6 pt-4 space-y-2">
              {staffError && (
                <InfoBar tone="amber" icon="warning" role="alert">
                  {staffError}
                </InfoBar>
              )}
              {staffSuccess && (
                <InfoBar tone="green" icon="check" role="status">
                  {staffSuccess}
                </InfoBar>
              )}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-brand-rule bg-slate-50 text-brand-muted uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-6 font-semibold">Name</th>
                  <th className="py-3 px-4 font-semibold">Email</th>
                  <th className="py-3 px-4 font-semibold">Role</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-6 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-rule/80">
                {staff.map((member) => {
                  const isSelf = member.userId === currentUser?.userId;
                  const busy = updatingId === member.userId;
                  return (
                    <tr key={member.userId} className="bg-white hover:bg-slate-50/60">
                      <td className="py-3.5 px-6 font-semibold text-brand-navy whitespace-nowrap">
                        {member.fullName}
                        {isSelf && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-brand-muted text-[10px] font-semibold">
                            You
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-brand-muted tabular-nums whitespace-nowrap">
                        {member.email}
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          aria-label={`Role for ${member.fullName}`}
                          value={member.role}
                          disabled={!isCaptain || isSelf}
                          onChange={async (e) => {
                            setStaffError(null);
                            setStaffSuccess(null);
                            const r = await updateStaff(member.userId, {
                              role: e.target.value as UserRole,
                            });
                            if (!r.ok) {
                              setStaffError(r.error ?? "Could not update role.");
                            } else {
                              setStaffSuccess(`Updated role for ${member.fullName}.`);
                            }
                          }}
                          className="h-8 px-2.5 rounded-md bg-white border border-brand-rule text-xs text-brand-navy disabled:opacity-60"
                        >
                          {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                            <option key={role} value={role}>
                              {ROLE_META[role].label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            member.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-700"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              member.isActive ? "bg-emerald-500" : "bg-red-500"
                            }`}
                          />
                          {member.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={!isCaptain || isSelf || busy}
                            onClick={() => {
                              setResetError(null);
                              setResetPasswordVal("");
                              setShowResetPw(false);
                              setResetTarget(member);
                            }}
                            className="h-8 px-2.5 rounded-md border border-brand-rule bg-white hover:bg-brand-gray text-brand-navy text-xs font-semibold transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            Reset Password
                          </button>
                          <button
                            type="button"
                            disabled={!isCaptain || isSelf || busy}
                            onClick={() =>
                              member.isActive
                                ? setConfirmDeactivate(member)
                                : handleToggleActive(member, true)
                            }
                            className="h-8 px-3 rounded-md border border-brand-rule text-xs font-semibold text-brand-navy hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            {busy ? "Saving..." : member.isActive ? "Deactivate" : "Reactivate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AdminCard>
      )}

      {/* TAB 2: ACTIVITY LOG */}
      {activeTab === "activity" && (
        <AdminCard
          title="Activity Log"
          noBodyPadding
          rightSlot={
            <button
              type="button"
              onClick={() => {
                setSortOrder((prev) => (prev === "newest" ? "oldest" : "newest"));
                setPage(1);
              }}
              className="h-8 px-3 rounded-md border border-brand-rule bg-white hover:bg-slate-50 text-xs font-semibold text-brand-navy inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowDownUp className="w-3.5 h-3.5 text-brand-muted" />
              {sortOrder === "newest" ? "Newest first" : "Oldest first"}
            </button>
          }
        >
          {/* Compact Filter Bar */}
          <div className="px-6 py-4 border-b border-brand-rule bg-slate-50/70 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-brand-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search staff, record #, or details..."
                className="w-full h-9 pl-9 pr-3 rounded-md bg-white border border-brand-rule text-xs text-brand-navy focus:outline-none focus:border-brand-royal"
              />
            </div>
            <select
              aria-label="Filter by action"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 px-3 rounded-md bg-white border border-brand-rule text-xs text-brand-navy"
            >
              <option value="ALL">All Actions</option>
              {auditActions.map((act) => (
                <option key={act} value={act}>
                  {getAuditActionMeta(act).label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 px-3 rounded-md bg-white border border-brand-rule text-xs text-brand-navy"
            >
              <option value="ALL">All Roles</option>
              {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                <option key={role} value={role}>
                  {ROLE_META[role].label}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-brand-rule bg-slate-50 text-brand-muted uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-6 font-semibold">Time</th>
                  <th className="py-3 px-4 font-semibold">Staff</th>
                  <th className="py-3 px-4 font-semibold">Action</th>
                  <th className="py-3 px-4 font-semibold">Record</th>
                  <th className="py-3 px-6 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-rule/80">
                {pagedLogs.map((log) => {
                  const meta = getAuditActionMeta(log.action);
                  const ts = formatAuditTimestamp(log.timestamp);
                  const linkedId = entryLinkMap.get(log.entityId);
                  return (
                    <tr key={log.id} className="bg-white hover:bg-slate-50/60">
                      <td
                        className="py-3 px-6 text-brand-muted tabular-nums whitespace-nowrap"
                        title={ts.full}
                      >
                        {ts.date} · {ts.time}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-semibold text-brand-navy">{log.actor}</span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-brand-navy text-[11px] font-semibold">
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                        {linkedId ? (
                          <Link
                            href={`/blotter/${linkedId}`}
                            className="font-semibold text-brand-royal hover:underline"
                          >
                            {log.entityId}
                          </Link>
                        ) : (
                          <span className="text-brand-muted">{log.entityId}</span>
                        )}
                      </td>
                      <td className="py-3 px-6 text-brand-navy/90 leading-snug">
                        {humanizeLogDetails(log.details)}
                      </td>
                    </tr>
                  );
                })}
                {pagedLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-brand-muted">
                      No matching activity found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-6 py-3 border-t border-brand-rule bg-slate-50/70 flex items-center justify-between text-xs">
              <span className="text-brand-muted tabular-nums">
                Page {safePage} of {totalPages} ({filteredLogs.length} entries)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5 rounded-md bg-white border border-brand-rule font-semibold text-brand-navy inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 px-2.5 rounded-md bg-white border border-brand-rule font-semibold text-brand-navy inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </AdminCard>
      )}

      {/* TAB 3: DATA QUALITY & HIGH-ACTIVITY RULE */}
      {activeTab === "data" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <AdminCard title="Data Quality" rightSlot={<span className="text-xs font-medium text-brand-muted tabular-nums">{quality.total} checked</span>}>
            <div className="flex items-center gap-3">
              <p className="tabular-nums text-[34px] leading-none font-semibold text-brand-navy">
                {Math.max(0, 100 - quality.percent)}%
              </p>
              {quality.provisional ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                  Provisional
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Clean
                </span>
              )}
            </div>

            <p className="text-xs text-brand-muted mt-2.5 leading-relaxed">
              {quality.issues.length === 0
                ? "All verified records have complete, standardized categories and locations."
                : `${quality.issues.length} of ${quality.total} verified records have a missing or custom category/address.`}
            </p>

            <div className="mt-4 space-y-1.5">
              <div className="h-2 rounded-full bg-slate-100 w-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    quality.provisional ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                  style={{ width: `${Math.max(0, 100 - quality.percent)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-brand-muted tabular-nums">
                <span>{Math.max(0, 100 - quality.percent)}% clean</span>
                <span>
                  {quality.percent}% need review (max {PROVISIONAL_THRESHOLD_PERCENT}%)
                </span>
              </div>
            </div>

            {canSeeReviewList && (
              <div className="mt-5 pt-4 border-t border-brand-rule flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                    Records needing review ({quality.issues.length})
                  </span>
                  {quality.issues.length > 0 && (
                    <Link
                      href="/blotter"
                      className="text-xs font-semibold text-brand-royal hover:text-brand-navy transition-colors"
                    >
                      View all
                    </Link>
                  )}
                </div>

                {quality.issues.length === 0 ? (
                  <p className="text-xs text-brand-muted py-2">
                    All verified records pass category and location checks.
                  </p>
                ) : (
                  <ul className="divide-y divide-brand-rule/70">
                    {quality.issues.slice(0, 3).map(({ entry, problems }) => {
                      const reasonText = problems.join("; ");
                      return (
                        <li
                          key={entry.id}
                          className="h-9 flex items-center justify-between gap-2 text-xs"
                        >
                          <Link
                            href={`/blotter/${entry.id}`}
                            className="tabular-nums font-semibold text-brand-navy hover:text-brand-royal shrink-0"
                          >
                            {entry.entryNo}
                          </Link>
                          <span
                            className="text-brand-muted truncate min-w-0 flex-1"
                            title={reasonText}
                          >
                            {reasonText}
                          </span>
                          <Link
                            href={`/blotter/${entry.id}`}
                            className="text-xs font-semibold text-brand-royal hover:text-brand-navy shrink-0"
                          >
                            View
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </AdminCard>

          {canEditThreshold && (
            <AdminCard
              title="High-Activity Area Rule"
              subtitle={`Currently ${settings.threshold.count}+ incidents in one zone within ${settings.threshold.days} days.`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <div>
                  <label
                    htmlFor="rule-count"
                    className="block text-xs text-brand-muted mb-1 whitespace-nowrap"
                  >
                    Incidents
                  </label>
                  <input
                    id="rule-count"
                    type="number"
                    min={1}
                    max={50}
                    value={ruleCount}
                    onChange={(e) => setRuleCount(e.target.value)}
                    className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-sm text-brand-navy tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rule-days"
                    className="block text-xs text-brand-muted mb-1 whitespace-nowrap"
                  >
                    Within (days)
                  </label>
                  <input
                    id="rule-days"
                    type="number"
                    min={1}
                    max={365}
                    value={ruleDays}
                    onChange={(e) => setRuleDays(e.target.value)}
                    className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-sm text-brand-navy tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveThreshold}
                  className="w-full h-10 px-3 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  Save Rule
                </button>
              </div>
              <p className="text-xs text-brand-muted mt-3 leading-relaxed">
                Areas that reach this rule are listed under High-Activity Areas on the Overview page.
              </p>
            </AdminCard>
          )}
        </div>
      )}

      {/* TAB 4: SETTINGS & BACKUP */}
      {activeTab === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <AdminCard title="Modules">
            <div className="divide-y divide-brand-rule">
              <div className="pb-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-brand-navy">Hotspot Map</p>
                  <p className="text-xs text-brand-muted mt-0.5">
                    Show the area-level incident map in the sidebar.
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.heatmapEnabled}
                  disabled={!isCaptain}
                  ariaLabel="Toggle Hotspot Map"
                  onChange={() => toggleSetting("heatmapEnabled")}
                />
              </div>
              <div className="pt-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-brand-navy">Assisted OCR</p>
                  <p className="text-xs text-brand-muted mt-0.5">
                    Allow photo scan upload and AI extraction in Encode Blotter.
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.ocrEnabled}
                  disabled={!isCaptain}
                  ariaLabel="Toggle Assisted OCR"
                  onChange={() => toggleSetting("ocrEnabled")}
                />
              </div>
            </div>
          </AdminCard>

          <AdminCard title="Database Backup">
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-brand-muted">Last backup</span>
                <span className="font-semibold text-brand-navy tabular-nums">
                  {lastBackupLabel}
                </span>
              </div>
              <p className="text-xs text-brand-muted leading-relaxed">
                Download a full JSON copy of all blotter records, staff accounts, settings, and
                activity logs.
              </p>
              <button
                type="button"
                disabled={!isCaptain}
                onClick={() => {
                  window.location.href = "/api/backup/snapshot";
                  window.setTimeout(() => {
                    refreshWorkspace();
                  }, 1200);
                }}
                className="h-9 px-4 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Backup (JSON)
              </button>
            </div>
          </AdminCard>
        </div>
      )}

      {/* ADD STAFF MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowAddModal(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative bg-white w-full max-w-md rounded-lg border border-brand-rule p-6 space-y-4 z-10 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-brand-navy">
                Add Staff Member
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-brand-muted hover:text-brand-navy"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {staffError && (
              <InfoBar tone="amber" icon="warning" role="alert">
                {staffError}
              </InfoBar>
            )}

            <form onSubmit={handleCreateStaff} className="space-y-3.5">
              <div>
                <label htmlFor="add-name" className="block text-xs font-semibold text-brand-navy mb-1">
                  Full Name
                </label>
                <input
                  id="add-name"
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="e.g. Desk Officer J. Cruz"
                  className="w-full h-9 px-3 rounded-md bg-white border border-brand-rule text-xs"
                />
              </div>
              <div>
                <label htmlFor="add-email" className="block text-xs font-semibold text-brand-navy mb-1">
                  Email
                </label>
                <input
                  id="add-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="name@malamig.gov.ph"
                  className="w-full h-9 px-3 rounded-md bg-white border border-brand-rule text-xs"
                />
              </div>
              <div>
                <label htmlFor="add-pw" className="block text-xs font-semibold text-brand-navy mb-1">
                  Initial Password (min. 8 chars)
                </label>
                <div className="relative">
                  <input
                    id="add-pw"
                    type={showNewPassword ? "text" : "password"}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full h-9 pl-3 pr-9 rounded-md bg-white border border-brand-rule text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-muted hover:text-brand-navy"
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="add-role" className="block text-xs font-semibold text-brand-navy mb-1">
                  Role
                </label>
                <select
                  id="add-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full h-9 px-3 rounded-md bg-white border border-brand-rule text-xs"
                >
                  {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_META[role].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="h-9 px-3.5 rounded-md border border-brand-rule text-xs font-semibold text-brand-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={staffSaving}
                  className="h-9 px-4 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold disabled:opacity-60"
                >
                  {staffSaving ? "Adding..." : "Add Staff"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DEACTIVATE MODAL */}
      {confirmDeactivate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setConfirmDeactivate(null)}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            className="relative bg-white w-full max-w-sm rounded-lg border border-brand-rule p-6 space-y-4 z-10 shadow-xl"
          >
            <h3 className="font-display text-base font-bold text-brand-navy">
              Deactivate {confirmDeactivate.fullName}?
            </h3>
            <p className="text-xs text-brand-muted leading-relaxed">
              They will be signed out and blocked from accessing the Barangay Blotter Management System. Past records and activity
              logs are kept.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeactivate(null)}
                className="h-9 px-3.5 rounded-md border border-brand-rule text-xs font-semibold text-brand-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleToggleActive(confirmDeactivate, false)}
                className="h-9 px-4 rounded-md bg-[#DC2626] hover:bg-[#991B1B] text-white text-xs font-semibold"
              >
                Deactivate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESET STAFF PASSWORD MODAL */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setResetTarget(null)}
          />
          <form
            role="dialog"
            aria-modal="true"
            aria-label={`Reset password for ${resetTarget.fullName}`}
            onSubmit={async (e) => {
              e.preventDefault();
              setResetError(null);
              if (resetPasswordVal.length < 8) {
                setResetError("Temporary password must be at least 8 characters.");
                return;
              }
              setResetSaving(true);
              const r = await resetStaffPassword(resetTarget.userId, resetPasswordVal);
              setResetSaving(false);
              if (!r.ok) {
                setResetError(r.error ?? "Could not reset password.");
                return;
              }
              setStaffSuccess(
                `Password reset for ${resetTarget.fullName}. They have been signed out and can log in with the new temporary password.`
              );
              setResetTarget(null);
              setResetPasswordVal("");
            }}
            className="relative bg-white w-full max-w-md rounded-lg border border-brand-rule p-6 space-y-4 z-10 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-brand-navy">
                  Reset Password — {resetTarget.fullName}
                </h3>
                <p className="text-xs text-brand-muted mt-0.5">
                  Set a temporary password for <strong>{resetTarget.email}</strong>. Their current
                  sessions will be signed out.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close reset password modal"
                onClick={() => setResetTarget(null)}
                className="p-1 text-brand-muted hover:text-brand-navy cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="reset-staff-pw"
                className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
              >
                New Temporary Password (min. 8 characters)
              </label>
              <div className="relative">
                <input
                  id="reset-staff-pw"
                  type={showResetPw ? "text" : "password"}
                  required
                  minLength={8}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Enter temporary password"
                  className="w-full h-10 pl-3 pr-10 rounded-md bg-white border border-brand-rule text-sm text-brand-navy focus:outline-none focus:border-brand-royal"
                />
                <button
                  type="button"
                  aria-label={showResetPw ? "Hide password" : "Show password"}
                  onClick={() => setShowResetPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-muted hover:text-brand-navy"
                >
                  {showResetPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {resetError && (
              <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                {resetError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-9 px-4 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-xs font-semibold text-brand-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetSaving}
                className="h-9 px-4 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {resetSaving ? "Resetting..." : "Set Temporary Password"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ROLE PERMISSIONS MODAL */}
      {showPermissionsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowPermissionsModal(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative bg-white w-full max-w-2xl max-h-[85vh] flex flex-col rounded-lg border border-brand-rule z-10 shadow-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-brand-rule flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-brand-navy">
                Role Permissions
              </h3>
              <button
                type="button"
                aria-label="Close role permissions"
                onClick={() => setShowPermissionsModal(false)}
                className="p-1 text-brand-muted hover:text-brand-navy cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-brand-rule bg-slate-50 text-brand-muted uppercase tracking-wider text-[11px]">
                    <th className="py-2.5 px-5 font-semibold">Feature</th>
                    {(["desk_officer", "lupon", "bantay_bayan", "captain"] as UserRole[]).map(
                      (r) => (
                        <th key={r} className="py-2.5 px-3 text-center font-semibold">
                          {ROLE_META[r].short}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-rule/80">
                  {PERMISSION_ROWS.map((row) => (
                    <tr key={row.cap} className="bg-white">
                      <td className="py-2.5 px-5 font-medium text-brand-navy">{row.label}</td>
                      {(["desk_officer", "lupon", "bantay_bayan", "captain"] as UserRole[]).map(
                        (r) => (
                          <td key={r} className="py-2.5 px-3 text-center">
                            {can(r, row.cap) ? (
                              <Check className="w-4 h-4 text-emerald-600 mx-auto" />
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        )
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-5 py-3 text-[11px] text-brand-muted border-t border-brand-rule bg-slate-50/70">
                Note: Lupon only views cases with status Referred to Lupon, and can set them to Resolved or Withdrawn with remarks.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
