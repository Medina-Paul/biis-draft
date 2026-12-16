"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Eye,
  EyeOff,
  Lock,
  MicOff,
  Search,
  ShieldCheck,
  Sliders,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { READINESS_LABELS, ROLE_META, useBiis } from "@/components/BiisProvider";
import {
  AdminCard,
  collapseConsecutiveLogs,
  formatAuditTimestamp,
  getAuditActionMeta,
  InfoBar,
  ToggleSwitch,
} from "@/components/AdminPrimitives";
import { can, type Capability } from "@/lib/permissions";
import type { ReadinessChecklist, StaffProfile, UserRole } from "@/lib/types";

type AdminTab = "staff" | "modules" | "backup" | "matrix" | "audit";

const AUDIT_PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

// Grouped strictly for readability; permissions remain dynamically driven by `can()`.
const PERMISSION_GROUPS: {
  group: string;
  rows: { capability: string; cap: Capability }[];
}[] = [
  {
    group: "Dashboard & Encoding",
    rows: [
      {
        capability: "Full overview dashboard (names, watchlist; others see counts only)",
        cap: "overview_full",
      },
      { capability: "Encode blotter / OCR assist", cap: "encode" },
      { capability: "Verify OCR-extracted records", cap: "verify" },
    ],
  },
  {
    group: "Records & Privacy",
    rows: [
      {
        capability:
          "Blotter registry + record detail (Lupon: Under Mediation, Settled, CFA Issued only)",
        cap: "registry",
      },
      { capability: "Reveal masked sensitive fields (reason logged)", cap: "reveal" },
    ],
  },
  {
    group: "Cases",
    rows: [
      {
        capability: "Update case status / referral (Lupon: Lupon statuses only)",
        cap: "update_status",
      },
      { capability: "Correct a locked entry (written reason required)", cap: "correct" },
      { capability: "Approve record voiding", cap: "void" },
    ],
  },
  {
    group: "Maps & Exports",
    rows: [
      { capability: "De-identified hotspot map", cap: "heatmap" },
      { capability: "Export masked CSV (audit-logged)", cap: "export" },
      { capability: "Admin, audit trail, settings", cap: "admin" },
    ],
  },
];

const PRIVACY_CONTROLS: { control: string; tech: string; note: string }[] = [
  {
    control: "Database & encryption in transit",
    tech: "Neon Postgres · TLS",
    note: "Records, staff profiles, and audit logs persist in Lakebase Postgres over TLS.",
  },
  {
    control: "Access controls (RBAC)",
    tech: "Server-enforced · Neon Auth + Elysia",
    note: "HTTP-only sessions with server-side capability checks on every route.",
  },
  {
    control: "Audit logging",
    tech: "Append-only RA 10173 log",
    note: "Sign-in/out, create, verify, reveal, export, void, access-denied, staff and setting changes are logged.",
  },
  {
    control: "Retention and backup",
    tech: "Neon Branching · PITR",
    note: "Point-in-time restore and branching supported via Neon Lakebase Postgres.",
  },
];

const SAFEGUARD_ITEMS = [
  {
    icon: Lock,
    title: "Private internal console",
    description: "No public citizen portal or unauthenticated record lookup.",
  },
  {
    icon: MicOff,
    title: "No audio or voice recording",
    description: "Voice-to-text and audio capture are excluded across intake and case tracking.",
  },
  {
    icon: Database,
    title: "Append-only record integrity",
    description:
      "Finalized records cannot be hard-deleted; voiding requires a documented reason and Captain approval.",
  },
];

export default function AdminAuditPage() {
  const {
    settings,
    toggleSetting,
    auditLogs,
    activeRole,
    currentUser,
    staff,
    createStaff,
    updateStaff,
    entries,
    setReadiness,
    refreshWorkspace,
  } = useBiis();

  const isCaptain = activeRole === "captain";
  const [activeTab, setActiveTab] = useState<AdminTab>(isCaptain ? "staff" : "modules");

  // Staff provisioning modal & deactivation confirmation state
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>("desk_officer");
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffSuccess, setStaffSuccess] = useState<string | null>(null);
  const [confirmDeactivateMember, setConfirmDeactivateMember] = useState<StaffProfile | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);

  // Audit Log filter, sort, collapse & pagination state
  const [actionFilter, setActionFilter] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [auditSearch, setAuditSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState<number>(25);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});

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
      setStaffError(res.error ?? "Failed to create staff account.");
      return;
    }
    setStaffSuccess(`Provisioned ${newFullName} (${newEmail}) as ${ROLE_META[newRole].label}.`);
    setNewFullName("");
    setNewEmail("");
    setNewPassword("");
    setShowNewPassword(false);
    setNewRole("desk_officer");
    setShowAddStaffModal(false);
  };

  const handleConfirmDeactivate = async () => {
    if (!confirmDeactivateMember) return;
    setStaffError(null);
    setStatusUpdatingId(confirmDeactivateMember.userId);
    const r = await updateStaff(confirmDeactivateMember.userId, { isActive: false });
    setStatusUpdatingId(null);
    if (!r.ok) {
      setStaffError(r.error ?? "Could not deactivate account.");
    } else {
      setStaffSuccess(`Deactivated ${confirmDeactivateMember.fullName}.`);
    }
    setConfirmDeactivateMember(null);
  };

  const handleReactivate = async (member: StaffProfile) => {
    setStaffError(null);
    setStatusUpdatingId(member.userId);
    const r = await updateStaff(member.userId, { isActive: true });
    setStatusUpdatingId(null);
    if (!r.ok) {
      setStaffError(r.error ?? "Could not reactivate account.");
    } else {
      setStaffSuccess(`Reactivated ${member.fullName}.`);
    }
  };

  // Lookup map so Audit Log entity references (e.g. BLM-2026-0050) link to Record Detail
  const entryLinkMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      map.set(e.entryNo, e.id);
      map.set(e.id, e.id);
    }
    return map;
  }, [entries]);
  const canOpenRecord = can(activeRole, "registry");

  const auditActions = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.action))).sort(),
    [auditLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const matched = auditLogs.filter((log) => {
      if (actionFilter !== "ALL" && log.action !== actionFilter) return false;
      if (roleFilter !== "ALL" && log.role !== roleFilter) return false;
      if (!q) return true;
      const actionLabel = getAuditActionMeta(log.action).label.toLowerCase();
      return (
        log.actor.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        actionLabel.includes(q)
      );
    });
    return sortOrder === "oldest" ? [...matched].reverse() : matched;
  }, [auditLogs, actionFilter, roleFilter, auditSearch, sortOrder]);

  const collapsedLogGroups = useMemo(
    () => collapseConsecutiveLogs(filteredLogs),
    [filteredLogs]
  );

  const hasAuditFilters =
    actionFilter !== "ALL" || roleFilter !== "ALL" || auditSearch.trim() !== "";

  const clearAuditFilters = () => {
    setActionFilter("ALL");
    setRoleFilter("ALL");
    setAuditSearch("");
    setAuditPage(1);
  };

  const auditTotalPages = Math.max(1, Math.ceil(collapsedLogGroups.length / auditPageSize));
  const safeAuditPage = Math.min(auditPage, auditTotalPages);
  const pagedGroups = useMemo(() => {
    const start = (safeAuditPage - 1) * auditPageSize;
    return collapsedLogGroups.slice(start, start + auditPageSize);
  }, [collapsedLogGroups, safeAuditPage, auditPageSize]);

  const auditPageNumbers = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (auditTotalPages <= 7) {
      for (let i = 1; i <= auditTotalPages; i += 1) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeAuditPage > 3) pages.push("ellipsis");
    for (
      let i = Math.max(2, safeAuditPage - 1);
      i <= Math.min(auditTotalPages - 1, safeAuditPage + 1);
      i += 1
    ) {
      pages.push(i);
    }
    if (safeAuditPage < auditTotalPages - 2) pages.push("ellipsis");
    pages.push(auditTotalPages);
    return pages;
  }, [auditTotalPages, safeAuditPage]);

  const lastBackupLabel = new Date(settings.lastBackupAt).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const readinessKeys = Object.keys(READINESS_LABELS) as (keyof ReadinessChecklist)[];
  const completedReadinessCount = readinessKeys.filter((k) => settings.readiness[k]).length;
  const readyForPilot = completedReadinessCount === readinessKeys.length;
  const readinessPct = Math.round((completedReadinessCount / readinessKeys.length) * 100);

  const tabs: { id: AdminTab; label: string; badge?: number; hidden?: boolean }[] = [
    { id: "staff", label: "Staff", badge: staff.length, hidden: !isCaptain },
    { id: "modules", label: "Modules & Privacy" },
    { id: "backup", label: "Backup" },
    { id: "matrix", label: "Access Matrix" },
    { id: "audit", label: "Audit Log", badge: auditLogs.length },
  ];

  const visibleTabs = tabs.filter((t) => !t.hidden);
  const effectiveTab: AdminTab =
    activeTab === "staff" && !isCaptain ? "modules" : activeTab;

  return (
    <div className="w-full space-y-6">
      {/* 2. Page Header */}
      <section className="bg-white border border-brand-rule rounded-lg p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Governance, RBAC &amp; Data Privacy Controls
          </span>
          <h1 className="font-display text-2xl font-bold text-brand-navy mt-1">
            Administration &amp; RA 10173 Audit Trail
          </h1>
          <p className="text-xs text-brand-muted mt-1 max-w-2xl leading-relaxed">
            Manage Barangay Malamig staff accounts, role-based permissions (Neon Auth + Elysia
            RBAC), optional module toggles, and the RA 10173 audit trail.
          </p>
        </div>

        {/* Two Non-Clickable Stat Chips */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 text-brand-navy text-xs font-semibold tabular-nums">
            <Database className="w-3.5 h-3.5 text-brand-muted" aria-hidden="true" />
            {entries.length} records
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 text-brand-navy text-xs font-semibold tabular-nums">
            <Users className="w-3.5 h-3.5 text-brand-muted" aria-hidden="true" />
            {staff.length} staff
          </span>
        </div>
      </section>

      {/* 1. Sticky In-Page Tab Bar (Horizontally Scrollable Pill Row on Mobile) */}
      <nav
        aria-label="Administration sections"
        className="sticky top-[82px] z-10 bg-white/95 backdrop-blur-xs border border-brand-rule rounded-lg p-1.5 shadow-xs overflow-x-auto"
      >
        <div role="tablist" className="flex items-center gap-1 min-w-max">
          {visibleTabs.map((tab) => {
            const selected = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`h-9 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                  selected
                    ? "bg-brand-navy text-white shadow-xs"
                    : "text-brand-muted hover:text-brand-navy hover:bg-slate-100"
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums leading-none ${
                      selected
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* TAB 1: Staff Accounts & Role Assignment */}
      {effectiveTab === "staff" && isCaptain && (
        <AdminCard
          category="Neon Auth + Staff Profiles"
          title="Staff Accounts & Role Assignment"
          subtitle="Provision authorized barangay staff accounts and manage role assignments."
          noBodyPadding
          rightSlot={
            <button
              type="button"
              onClick={() => {
                setStaffError(null);
                setShowAddStaffModal(true);
              }}
              className="h-9 px-3.5 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Add staff member
            </button>
          }
        >
          {(staffError || staffSuccess) && (
            <div className="px-6 pt-4 space-y-2">
              {staffError && (
                <InfoBar tone="amber" icon="warning" role="alert">
                  <div className="flex items-center justify-between gap-3">
                    <span>{staffError}</span>
                    <button
                      type="button"
                      onClick={() => setStaffError(null)}
                      className="text-amber-800 hover:text-amber-950 font-semibold"
                      aria-label="Dismiss message"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </InfoBar>
              )}
              {staffSuccess && (
                <InfoBar tone="green" icon="check" role="status">
                  <div className="flex items-center justify-between gap-3">
                    <span>{staffSuccess}</span>
                    <button
                      type="button"
                      onClick={() => setStaffSuccess(null)}
                      className="text-emerald-800 hover:text-emerald-950 font-semibold"
                      aria-label="Dismiss message"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </InfoBar>
              )}
            </div>
          )}

          {/* Desktop Staff Table */}
          <div className="hidden md:block pt-4">
            <table className="w-full table-fixed text-left border-collapse">
              <thead>
                <tr className="bg-brand-navy text-white text-[11px] uppercase tracking-wider">
                  <th className="py-3.5 px-6 font-bold w-[40%]">Staff Member</th>
                  <th className="py-3.5 px-4 font-bold w-[28%]">Role</th>
                  <th className="py-3.5 px-4 font-bold w-[16%]">Status</th>
                  <th className="py-3.5 px-6 font-bold text-right w-[16%]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-rule/80 text-sm">
                {staff.map((member, idx) => {
                  const isSelf = member.userId === currentUser?.userId;
                  const busy = statusUpdatingId === member.userId;
                  return (
                    <tr
                      key={member.userId}
                      className={`h-[64px] ${
                        idx % 2 === 1 ? "bg-brand-gray/35" : "bg-white"
                      } hover:bg-brand-royal/[0.05] transition-colors`}
                    >
                      <td className="py-2 px-6 align-middle">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold text-brand-navy truncate">
                              {member.fullName}
                            </span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold leading-none shrink-0">
                                You
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-brand-muted truncate">
                            {member.email}
                          </span>
                        </div>
                      </td>

                      <td className="py-2 px-4 align-middle">
                        <select
                          aria-label={`Role for ${member.fullName}`}
                          value={member.role}
                          disabled={isSelf}
                          onChange={async (e) => {
                            setStaffError(null);
                            const r = await updateStaff(member.userId, {
                              role: e.target.value as UserRole,
                            });
                            if (!r.ok) setStaffError(r.error ?? "Could not update role.");
                          }}
                          className="h-9 px-2.5 w-full max-w-[230px] rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-xs font-medium text-brand-navy disabled:bg-slate-50 disabled:text-brand-muted disabled:cursor-not-allowed"
                        >
                          {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                            <option key={role} value={role}>
                              {ROLE_META[role].label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-2 px-4 align-middle whitespace-nowrap">
                        {member.isActive ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Inactive
                          </span>
                        )}
                      </td>

                      <td className="py-2 px-6 align-middle text-right whitespace-nowrap">
                        {!isSelf &&
                          (member.isActive ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeactivateMember(member)}
                              className="px-2.5 py-1 rounded text-xs font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              Deactivate
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleReactivate(member)}
                              className="px-2.5 py-1 rounded text-xs font-semibold text-brand-royal hover:text-brand-navy hover:bg-brand-royal/10 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              Reactivate
                            </button>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Staff Stacked Cards */}
          <div className="md:hidden p-4 space-y-3 bg-brand-gray/30">
            {staff.map((member) => {
              const isSelf = member.userId === currentUser?.userId;
              const busy = statusUpdatingId === member.userId;
              return (
                <article
                  key={member.userId}
                  className="bg-white border border-brand-rule rounded-lg p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-brand-navy truncate">
                          {member.fullName}
                        </p>
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold leading-none shrink-0">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-brand-muted truncate mt-0.5">{member.email}</p>
                    </div>
                    {member.isActive ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                        Inactive
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-brand-rule/70">
                    <select
                      aria-label={`Role for ${member.fullName}`}
                      value={member.role}
                      disabled={isSelf}
                      onChange={async (e) => {
                        setStaffError(null);
                        const r = await updateStaff(member.userId, {
                          role: e.target.value as UserRole,
                        });
                        if (!r.ok) setStaffError(r.error ?? "Could not update role.");
                      }}
                      className="h-9 px-2.5 flex-1 min-w-0 rounded-md bg-white border border-brand-rule text-xs font-medium text-brand-navy disabled:bg-slate-50 disabled:text-brand-muted"
                    >
                      {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                        <option key={role} value={role}>
                          {ROLE_META[role].label}
                        </option>
                      ))}
                    </select>

                    {!isSelf &&
                      (member.isActive ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeactivateMember(member)}
                          className="px-2.5 py-1.5 rounded text-xs font-semibold text-red-600 hover:bg-red-50 shrink-0"
                        >
                          Deactivate
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReactivate(member)}
                          className="px-2.5 py-1.5 rounded text-xs font-semibold text-brand-royal hover:bg-brand-royal/10 shrink-0"
                        >
                          Reactivate
                        </button>
                      ))}
                  </div>
                </article>
              );
            })}
          </div>
        </AdminCard>
      )}

      {/* TAB 2: Modules & Privacy (Two Equal-Height 6/6 Paired Rows) */}
      {effectiveTab === "modules" && (
        <div className="space-y-6">
          {/* Paired Row 1 (6/6): Feature Toggles + RA 10173 Technical Safeguards */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-6">
              <AdminCard
                category="Barangay Captain Approvals"
                title="Optional Module Feature Toggles"
                subtitle="Enable or disable optional intelligence modules for all barangay staff."
                rightSlot={<Sliders className="w-4 h-4 text-brand-muted mt-1" aria-hidden="true" />}
              >
                {!isCaptain && (
                  <div className="mb-4">
                    <InfoBar tone="amber" icon="warning">
                      Signed in as <strong>{ROLE_META[activeRole].label}</strong>. Only the{" "}
                      <strong>Barangay Captain / Admin</strong> may modify system toggles.
                    </InfoBar>
                  </div>
                )}

                <div className="divide-y divide-brand-rule/80">
                  <div className="py-4 first:pt-0 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-brand-navy">
                        Blotter Hotspot Map (Area-Level Counts)
                      </p>
                      <p className="text-xs text-brand-muted mt-1 leading-relaxed line-clamp-2">
                        Enables the Barangay Malamig Leaflet incident density map (strictly
                        anonymized; pending Punong Barangay approval).
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={settings.heatmapEnabled}
                      disabled={!isCaptain}
                      onChange={() => toggleSetting("heatmapEnabled")}
                      ariaLabel="Toggle Blotter Hotspot Map"
                    />
                  </div>

                  <div className="py-4 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-brand-navy">
                        Optional Assisted OCR (Human-in-the-Loop)
                      </p>
                      <p className="text-xs text-brand-muted mt-1 leading-relaxed line-clamp-2">
                        Shows the side-by-side Scan Form (OCR Assist) tool in the Encoder for
                        handwritten blotters. Mandatory verification enforced.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={settings.ocrEnabled}
                      disabled={!isCaptain}
                      onChange={() => toggleSetting("ocrEnabled")}
                      ariaLabel="Toggle Optional Assisted OCR"
                    />
                  </div>
                </div>

                <div className="mt-auto pt-4">
                  <InfoBar tone="muted" icon="lock">
                    Every module toggle change is automatically recorded in the RA 10173 audit
                    trail.
                  </InfoBar>
                </div>
              </AdminCard>
            </div>

            <div className="lg:col-span-6">
              <AdminCard
                category="Data Privacy Act of 2012"
                title="RA 10173 Technical Safeguards"
                subtitle="Architectural safeguards built into Barangay Malamig BIIS."
                rightSlot={
                  <ShieldCheck className="w-4 h-4 text-brand-royal mt-1" aria-hidden="true" />
                }
              >
                <ul className="divide-y divide-brand-rule/80">
                  {SAFEGUARD_ITEMS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li
                        key={item.title}
                        className="py-3.5 first:pt-0 flex items-start gap-3.5"
                      >
                        <span className="w-8 h-8 rounded-full bg-blue-50 text-brand-royal flex items-center justify-center shrink-0 mt-0.5">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-brand-navy leading-snug">
                            {item.title}
                          </p>
                          <p className="text-xs text-brand-muted mt-0.5 leading-relaxed">
                            {item.description}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-auto pt-4">
                  <InfoBar tone="info" icon="info">
                    <strong className="font-semibold text-brand-navy">Compliance Note:</strong>{" "}
                    Technical controls (RBAC, encryption, audit logging) support RA 10173 but do
                    not by themselves constitute full legal compliance without Barangay Malamig
                    administrative policies and privacy notices.
                  </InfoBar>
                </div>
              </AdminCard>
            </div>
          </div>

          {/* Paired Row 2 (6/6): Data Privacy Control Status + Deployment Readiness */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-6">
              <AdminCard
                category="RA 10173 · Control Status"
                title="Data Privacy"
                subtitle="Active technical privacy controls enforced across the workspace."
              >
                <ul className="divide-y divide-brand-rule/80">
                  {PRIVACY_CONTROLS.map((item) => (
                    <li key={item.control} className="py-3.5 first:pt-0 last:pb-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-brand-navy leading-snug">
                            {item.control}
                          </p>
                          <p className="text-[11px] font-medium text-brand-muted mt-0.5">
                            {item.tech}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Active
                        </span>
                      </div>
                      <p className="text-xs text-brand-muted mt-1 leading-relaxed">{item.note}</p>
                    </li>
                  ))}
                </ul>
              </AdminCard>
            </div>

            <div className="lg:col-span-6">
              <AdminCard
                category="Captain Only"
                title="Deployment Readiness"
                subtitle="Governance milestones required before live-record pilot approval."
                rightSlot={
                  <span className="text-xs font-semibold text-brand-navy tabular-nums mt-1">
                    {completedReadinessCount} of {readinessKeys.length} completed
                  </span>
                }
              >
                {/* Progress Bar */}
                <div className="space-y-1.5 pb-4 border-b border-brand-rule/80">
                  <div className="flex items-center justify-between text-xs text-brand-muted">
                    <span>Checklist progress</span>
                    <span className="tabular-nums font-semibold text-brand-navy">
                      {readinessPct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 w-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        readyForPilot ? "bg-emerald-500" : "bg-brand-royal"
                      }`}
                      style={{ width: `${readinessPct}%` }}
                    />
                  </div>
                </div>

                {/* Checklist Rows */}
                <div className="divide-y divide-brand-rule/80 flex-1 flex flex-col justify-center">
                  {readinessKeys.map((key) => (
                    <label
                      key={key}
                      className="py-4 flex items-center gap-3 text-sm text-brand-navy cursor-pointer hover:bg-slate-50/70 px-2 -mx-2 rounded transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={settings.readiness[key]}
                        disabled={!isCaptain}
                        onChange={(e) => setReadiness(key, e.target.checked)}
                        className="w-5 h-5 accent-brand-navy rounded shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span className="font-medium leading-snug">{READINESS_LABELS[key]}</span>
                    </label>
                  ))}
                </div>

                {/* Bottom Status Bar + Muted Note */}
                <div className="mt-auto pt-4 space-y-2.5">
                  <InfoBar
                    tone={readyForPilot ? "green" : "amber"}
                    icon={readyForPilot ? "check" : "warning"}
                    role="status"
                  >
                    <strong className="font-semibold">
                      {readyForPilot
                        ? "Ready for controlled pilot"
                        : "Live-record processing: Deferred"}
                    </strong>{" "}
                    —{" "}
                    {readyForPilot
                      ? "All governance prerequisites have been recorded."
                      : "Complete all three Captain checklist items before moving off dummy records."}
                  </InfoBar>
                  <p className="text-xs text-brand-muted leading-relaxed">
                    Every change to this checklist is written to the audit trail. Checking all
                    three items does not enable live processing in this prototype.
                  </p>
                </div>
              </AdminCard>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Backup & Recovery */}
      {effectiveTab === "backup" && (
        <AdminCard
          category="Neon Postgres Snapshot"
          title="Backup & Recovery"
          subtitle="Export a complete Captain-only JSON backup and review recovery targets."
          rightSlot={
            <button
              type="button"
              onClick={() => {
                window.location.href = "/api/backup/snapshot";
                window.setTimeout(() => {
                  refreshWorkspace();
                }, 1200);
              }}
              disabled={!isCaptain}
              className="h-9 px-3.5 rounded-md bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download Neon Snapshot (JSON)
            </button>
          }
        >
          <div className="space-y-5">
            {/* Two Equal Metric Tiles */}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-slate-50 border border-brand-rule/80">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                  Last Recorded Backup
                </dt>
                <dd
                  className="mt-1.5 text-base font-semibold text-brand-navy tabular-nums"
                  role="status"
                >
                  {lastBackupLabel}
                </dd>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-brand-rule/80">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                  Recovery Target
                </dt>
                <dd className="mt-1.5 text-base font-semibold text-brand-navy">
                  Full restoration within 2 hours (Neon PITR)
                </dd>
              </div>
            </dl>

            <InfoBar tone="amber" icon="warning">
              If the system is unavailable for more than 4 hours, use the paper blotter process.
            </InfoBar>

            <p className="text-xs text-brand-muted leading-relaxed">
              Downloads a full Captain-only JSON snapshot of all blotters, staff profiles,
              settings, and audit logs from Neon Postgres and records a{" "}
              <strong className="font-semibold text-brand-navy">Snapshot export</strong> audit
              event.
            </p>
          </div>
        </AdminCard>
      )}

      {/* TAB 4: Role-Based Access Control Matrix */}
      {effectiveTab === "matrix" && (
        <AdminCard
          category="Access Boundaries (Enforced via Neon Auth + Elysia RBAC)"
          title="Role-Based Access Control Matrix"
          subtitle="Live capability matrix generated directly from server-enforced permission rules."
          noBodyPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs min-w-[640px]">
              <thead>
                <tr className="bg-brand-navy text-white uppercase tracking-wider text-[11px]">
                  <th className="sticky left-0 z-10 bg-brand-navy py-3.5 px-6 font-bold min-w-[260px]">
                    System Capability
                  </th>
                  {(["desk_officer", "lupon", "bantay_bayan", "captain"] as UserRole[]).map(
                    (role) => (
                      <th
                        key={role}
                        className={`py-3.5 px-4 text-center font-bold whitespace-nowrap ${
                          role === "captain" ? "bg-brand-royal/60 text-brand-gold" : ""
                        }`}
                      >
                        {ROLE_META[role].short}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-rule/80">
                {PERMISSION_GROUPS.map((section) => (
                  <React.Fragment key={section.group}>
                    <tr className="bg-slate-50/90">
                      <td
                        colSpan={5}
                        className="sticky left-0 py-2 px-6 text-[11px] font-semibold uppercase tracking-wider text-brand-muted"
                      >
                        {section.group}
                      </td>
                    </tr>
                    {section.rows.map((row, idx) => (
                      <tr
                        key={row.cap}
                        className={`h-[52px] ${
                          idx % 2 === 1 ? "bg-brand-gray/30" : "bg-white"
                        } hover:bg-brand-royal/[0.04] transition-colors`}
                      >
                        <td
                          className={`sticky left-0 py-2.5 px-6 text-sm font-medium text-brand-navy ${
                            idx % 2 === 1 ? "bg-[#F8F9FC]" : "bg-white"
                          }`}
                        >
                          {row.capability}
                        </td>
                        {(
                          ["desk_officer", "lupon", "bantay_bayan", "captain"] as UserRole[]
                        ).map((role) => {
                          const allowed = can(role, row.cap);
                          const isCaptainCol = role === "captain";
                          return (
                            <td
                              key={role}
                              className={`py-2.5 px-4 text-center align-middle ${
                                isCaptainCol ? "bg-blue-50/40" : ""
                              }`}
                            >
                              {allowed ? (
                                <span
                                  title={`${ROLE_META[role].label}: Allowed`}
                                  aria-label="Allowed"
                                  className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 inline-flex items-center justify-center"
                                >
                                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                </span>
                              ) : (
                                <span
                                  title={`${ROLE_META[role].label}: Not allowed`}
                                  aria-label="Not allowed"
                                  className="text-slate-300 font-medium text-sm select-none"
                                >
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </AdminCard>
      )}

      {/* TAB 5: System Audit Log */}
      {effectiveTab === "audit" && (
        <AdminCard
          category="Immutable Activity Monitor"
          title={`System Audit Log (${filteredLogs.length} of ${auditLogs.length} events)`}
          subtitle="Track authentication, record access, sensitive reveals, edits, and administrative changes."
          noBodyPadding
          rightSlot={
            <button
              type="button"
              onClick={() => {
                setSortOrder((prev) => (prev === "newest" ? "oldest" : "newest"));
                setAuditPage(1);
              }}
              className="h-8 px-3 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-xs font-semibold text-brand-navy inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowDownUp className="w-3.5 h-3.5 text-brand-muted" aria-hidden="true" />
              {sortOrder === "newest" ? "Newest first" : "Oldest first"}
            </button>
          }
        >
          {/* Clean Registry-Style Toolbar */}
          <div className="px-6 py-4 border-b border-brand-rule space-y-3 bg-white">
            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
              {/* Wider Search Input */}
              <div className="relative flex-1 min-w-0">
                <Search
                  className="w-4 h-4 text-brand-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="audit-search"
                  type="text"
                  value={auditSearch}
                  onChange={(e) => {
                    setAuditSearch(e.target.value);
                    setAuditPage(1);
                  }}
                  placeholder="Search actor, record number, action, or details..."
                  className="w-full h-10 pl-9 pr-8 rounded-md bg-brand-gray/70 focus:bg-white border border-brand-rule focus:border-brand-royal text-sm text-brand-navy placeholder:text-brand-muted/80 focus:outline-none transition-colors"
                />
                {auditSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditSearch("");
                      setAuditPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-muted hover:text-brand-navy p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-center gap-2.5 shrink-0">
                <select
                  aria-label="Filter by Action"
                  value={actionFilter}
                  onChange={(e) => {
                    setActionFilter(e.target.value);
                    setAuditPage(1);
                  }}
                  className="h-10 px-3 lg:w-[175px] rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-xs font-medium text-brand-navy"
                >
                  <option value="ALL">All Actions</option>
                  {auditActions.map((a) => (
                    <option key={a} value={a}>
                      {getAuditActionMeta(a).label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by Role"
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setAuditPage(1);
                  }}
                  className="h-10 px-3 lg:w-[175px] rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-xs font-medium text-brand-navy"
                >
                  <option value="ALL">All Roles</option>
                  {(Object.keys(ROLE_META) as UserRole[]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_META[r].label}
                    </option>
                  ))}
                </select>

                {hasAuditFilters && (
                  <button
                    type="button"
                    onClick={clearAuditFilters}
                    className="h-10 px-1.5 text-xs font-semibold text-brand-royal hover:text-brand-navy underline underline-offset-2 whitespace-nowrap cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            {/* Compact Action Color Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-brand-muted">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-semibold uppercase tracking-wider text-[10px] text-brand-navy">
                  Actions:
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-slate-400" />
                  Auth
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  Data views
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Edits &amp; updates
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Verification
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  Voids / denials
                </span>
              </div>
              <span>Identical consecutive events are grouped — click ×N to expand.</span>
            </div>
          </div>

          {/* Desktop Audit Table (Sticky Dark Navy Header) */}
          <div className="hidden lg:block max-h-[540px] overflow-y-auto">
            <table className="w-full table-fixed text-left border-collapse">
              <thead>
                <tr className="bg-brand-navy text-white text-[11px] uppercase tracking-wider">
                  <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-4 font-bold w-[132px]">
                    Timestamp
                  </th>
                  <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-4 font-bold w-[18%]">
                    Actor
                  </th>
                  <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-4 font-bold w-[180px]">
                    Action
                  </th>
                  <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-4 font-bold w-[135px]">
                    Entity
                  </th>
                  <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-4 font-bold">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-rule/80 text-sm">
                {pagedGroups.map((group, idx) => {
                  const log = group.primary;
                  const ts = formatAuditTimestamp(log.timestamp);
                  const meta = getAuditActionMeta(log.action);
                  const linkedEntryId = canOpenRecord ? entryLinkMap.get(log.entityId) : undefined;
                  const hasDupes = group.items.length > 1;
                  const isGroupExpanded = Boolean(expandedGroups[group.key]);
                  const isDetailExpanded = Boolean(expandedDetails[group.key]);

                  return (
                    <React.Fragment key={group.key}>
                      <tr
                        className={`h-[54px] ${
                          idx % 2 === 1 ? "bg-brand-gray/30" : "bg-white"
                        } hover:bg-brand-royal/[0.05] transition-colors`}
                      >
                        <td className="py-2 px-4 align-middle whitespace-nowrap" title={ts.full}>
                          <div className="text-xs font-medium text-slate-700 leading-tight">
                            {ts.date}
                          </div>
                          <div className="text-[11px] text-brand-muted leading-tight mt-0.5">
                            {ts.time}
                          </div>
                        </td>

                        <td className="py-2 px-4 align-middle">
                          <div
                            className="text-xs font-semibold text-brand-navy truncate leading-tight"
                            title={log.actor}
                          >
                            {log.actor}
                          </div>
                          <div className="text-[11px] text-brand-muted truncate leading-tight mt-0.5">
                            {ROLE_META[log.role]?.label ?? log.role}
                          </div>
                        </td>

                        <td className="py-2 px-4 align-middle whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              title={meta.description}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold leading-tight ${meta.pillClass}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`}
                                aria-hidden="true"
                              />
                              {meta.label}
                            </span>
                            {hasDupes && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGroups((prev) => ({
                                    ...prev,
                                    [group.key]: !prev[group.key],
                                  }))
                                }
                                title={`Click to ${isGroupExpanded ? "collapse" : "expand"} ${group.items.length} consecutive identical events`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold tabular-nums cursor-pointer"
                              >
                                <span>×{group.items.length}</span>
                                <ChevronDown
                                  className={`w-3 h-3 transition-transform ${
                                    isGroupExpanded ? "rotate-180" : ""
                                  }`}
                                />
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="py-2 px-4 align-middle whitespace-nowrap">
                          {linkedEntryId ? (
                            <Link
                              href={`/blotter/${linkedEntryId}`}
                              className="text-xs font-semibold text-brand-royal hover:text-brand-navy hover:underline tabular-nums"
                            >
                              {log.entityId}
                            </Link>
                          ) : (
                            <span
                              className="text-xs text-brand-muted truncate block"
                              title={log.entityId}
                            >
                              {log.entityId}
                            </span>
                          )}
                        </td>

                        <td className="py-2 px-4 align-middle">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedDetails((prev) => ({
                                ...prev,
                                [group.key]: !prev[group.key],
                              }))
                            }
                            title={log.details}
                            className={`w-full text-left text-xs text-brand-navy/90 cursor-pointer ${
                              isDetailExpanded ? "whitespace-normal leading-relaxed" : "truncate"
                            }`}
                          >
                            {log.details}
                          </button>
                        </td>
                      </tr>

                      {/* Expanded Individual Occurrences for Consecutive Duplicates */}
                      {hasDupes &&
                        isGroupExpanded &&
                        group.items.slice(1).map((subLog) => {
                          const subTs = formatAuditTimestamp(subLog.timestamp);
                          return (
                            <tr key={subLog.id} className="bg-slate-50/80 h-[44px]">
                              <td className="py-1.5 px-4 pl-6 align-middle whitespace-nowrap text-xs text-brand-muted">
                                {subTs.date} · {subTs.time}
                              </td>
                              <td className="py-1.5 px-4 align-middle text-xs text-brand-muted truncate">
                                {subLog.actor}
                              </td>
                              <td className="py-1.5 px-4 align-middle text-[11px] text-brand-muted">
                                {meta.label}
                              </td>
                              <td className="py-1.5 px-4 align-middle text-xs text-brand-muted truncate">
                                {subLog.entityId}
                              </td>
                              <td
                                className="py-1.5 px-4 align-middle text-xs text-brand-muted truncate"
                                title={subLog.details}
                              >
                                {subLog.details}
                              </td>
                            </tr>
                          );
                        })}
                    </React.Fragment>
                  );
                })}

                {collapsedLogGroups.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-sm text-brand-muted">
                      No audit events matched your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Audit Stacked Cards */}
          <div className="lg:hidden p-4 bg-brand-gray/30 space-y-3">
            {pagedGroups.map((group) => {
              const log = group.primary;
              const ts = formatAuditTimestamp(log.timestamp);
              const meta = getAuditActionMeta(log.action);
              const linkedEntryId = canOpenRecord ? entryLinkMap.get(log.entityId) : undefined;
              const hasDupes = group.items.length > 1;
              const isGroupExpanded = Boolean(expandedGroups[group.key]);

              return (
                <article
                  key={group.key}
                  className="bg-white border border-brand-rule rounded-lg p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${meta.pillClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                        {meta.label}
                      </span>
                      {hasDupes && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [group.key]: !prev[group.key],
                            }))
                          }
                          className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums"
                        >
                          ×{group.items.length}
                        </button>
                      )}
                    </div>
                    <span className="text-xs text-brand-muted shrink-0">{ts.full}</span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-brand-navy">{log.actor}</span>
                      <span className="text-brand-muted">
                        {" "}
                        · {ROLE_META[log.role]?.short ?? log.role}
                      </span>
                    </div>
                    {linkedEntryId ? (
                      <Link
                        href={`/blotter/${linkedEntryId}`}
                        className="font-semibold text-brand-royal hover:underline tabular-nums shrink-0"
                      >
                        {log.entityId}
                      </Link>
                    ) : (
                      <span className="text-brand-muted truncate max-w-[140px]">
                        {log.entityId}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-brand-navy/90 leading-relaxed break-words">
                    {log.details}
                  </p>

                  {hasDupes && isGroupExpanded && (
                    <ul className="pt-2 border-t border-brand-rule/70 space-y-1 text-[11px] text-brand-muted">
                      {group.items.slice(1).map((subLog) => (
                        <li key={subLog.id}>{formatAuditTimestamp(subLog.timestamp).full}</li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}

            {collapsedLogGroups.length === 0 && (
              <p className="py-10 text-center text-sm text-brand-muted">
                No audit events matched your filters.
              </p>
            )}
          </div>

          {/* Append-Only Slim Notice */}
          <div className="px-6 py-3 border-t border-brand-rule bg-white">
            <InfoBar tone="muted" icon="lock">
              Audit entries are append-only. They cannot be edited or deleted, and a demo reset
              keeps them.
            </InfoBar>
          </div>

          {/* Registry-Style Pagination Footer */}
          {collapsedLogGroups.length > 0 && (
            <div className="px-6 py-3 border-t border-brand-rule bg-brand-gray/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="text-brand-muted tabular-nums">
                  Showing {(safeAuditPage - 1) * auditPageSize + 1}–
                  {Math.min(safeAuditPage * auditPageSize, collapsedLogGroups.length)} of{" "}
                  {collapsedLogGroups.length} rows ({filteredLogs.length} events)
                </span>
                <label className="inline-flex items-center gap-2 text-brand-muted">
                  <span>Rows per page:</span>
                  <select
                    aria-label="Audit rows per page"
                    value={auditPageSize}
                    onChange={(e) => {
                      setAuditPageSize(Number(e.target.value));
                      setAuditPage(1);
                    }}
                    className="h-8 px-2 rounded-md bg-white border border-brand-rule text-xs font-semibold text-brand-navy tabular-nums focus:outline-none focus:border-brand-royal"
                  >
                    {AUDIT_PAGE_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={safeAuditPage <= 1}
                  onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5 rounded-md bg-white border border-brand-rule font-semibold text-xs text-brand-navy hover:bg-brand-gray disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>

                <div className="hidden sm:flex items-center gap-1">
                  {auditPageNumbers.map((item, i) =>
                    item === "ellipsis" ? (
                      <span key={`e-${i}`} className="px-1.5 text-brand-muted">
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setAuditPage(item)}
                        aria-current={item === safeAuditPage ? "page" : undefined}
                        className={`h-8 min-w-8 px-2 rounded-md border text-xs font-semibold tabular-nums transition-colors ${
                          item === safeAuditPage
                            ? "bg-brand-navy text-white border-brand-navy"
                            : "bg-white text-brand-navy border-brand-rule hover:bg-brand-gray"
                        }`}
                      >
                        {item}
                      </button>
                    )
                  )}
                </div>

                <span className="sm:hidden px-2 text-brand-muted tabular-nums">
                  {safeAuditPage} / {auditTotalPages}
                </span>

                <button
                  type="button"
                  disabled={safeAuditPage >= auditTotalPages}
                  onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                  className="h-8 px-2.5 rounded-md bg-white border border-brand-rule font-semibold text-xs text-brand-navy hover:bg-brand-gray disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </AdminCard>
      )}

      {/* ADD STAFF MEMBER MODAL */}
      {showAddStaffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => !staffSaving && setShowAddStaffModal(false)}
          />
          <form
            onSubmit={handleCreateStaff}
            className="relative bg-white w-full max-w-md rounded-lg border border-brand-rule shadow-xl overflow-hidden z-10"
          >
            <div className="px-6 py-4 border-b border-brand-rule flex items-center justify-between gap-2">
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                  Neon Auth Provisioning
                </span>
                <h3 className="font-display text-base font-semibold text-brand-navy mt-0.5">
                  Add Staff Member
                </h3>
              </div>
              <button
                type="button"
                disabled={staffSaving}
                onClick={() => setShowAddStaffModal(false)}
                aria-label="Close modal"
                className="p-1 text-brand-muted hover:text-brand-navy rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="staff-name"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
                >
                  Full name
                </label>
                <input
                  id="staff-name"
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="e.g. Desk Officer J. Cruz"
                  className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-sm text-brand-navy"
                />
              </div>

              <div>
                <label
                  htmlFor="staff-email"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
                >
                  Official email
                </label>
                <input
                  id="staff-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="j.cruz@malamig.gov.ph"
                  className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-sm text-brand-navy"
                />
              </div>

              <div>
                <label
                  htmlFor="staff-password"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
                >
                  Initial password
                </label>
                <div className="relative">
                  <input
                    id="staff-password"
                    type={showNewPassword ? "text" : "password"}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full h-10 pl-3 pr-10 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-sm text-brand-navy"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-muted hover:text-brand-navy p-1"
                  >
                    {showNewPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="staff-role"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
                >
                  Role
                </label>
                <select
                  id="staff-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-sm text-brand-navy"
                >
                  {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_META[role].label}
                    </option>
                  ))}
                </select>
              </div>

              {staffError && (
                <p role="alert" className="text-xs font-semibold text-red-600">
                  {staffError}
                </p>
              )}
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-brand-rule flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={staffSaving}
                onClick={() => setShowAddStaffModal(false)}
                className="h-9 px-4 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-xs font-semibold text-brand-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={staffSaving}
                className="h-9 px-4 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                {staffSaving ? "Adding..." : "Add Staff"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CONFIRM DEACTIVATE STAFF MODAL */}
      {confirmDeactivateMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => !statusUpdatingId && setConfirmDeactivateMember(null)}
          />
          <div className="relative bg-white w-full max-w-md rounded-lg border-t-4 border-t-red-600 border border-brand-rule p-6 space-y-4 shadow-xl z-10">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-base font-semibold text-brand-navy">
                  Deactivate {confirmDeactivateMember.fullName}?
                </h3>
                <p className="text-xs text-brand-muted mt-1 leading-relaxed">
                  <strong>{confirmDeactivateMember.email}</strong> will immediately lose BIIS
                  access. Past audit entries and encoded blotter records remain preserved, and
                  this action is written to the audit log.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={Boolean(statusUpdatingId)}
                onClick={() => setConfirmDeactivateMember(null)}
                className="h-9 px-4 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-xs font-semibold text-brand-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(statusUpdatingId)}
                onClick={handleConfirmDeactivate}
                className="h-9 px-4 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {statusUpdatingId ? "Deactivating..." : "Deactivate Account"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
