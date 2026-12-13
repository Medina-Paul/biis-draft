"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Database,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import { READINESS_LABELS, ROLE_META, useBiis } from "@/components/BiisProvider";
import { can, type Capability } from "@/lib/permissions";
import type { ReadinessChecklist, UserRole } from "@/lib/types";

// Rows are generated from the shared permission map, so this matrix always matches enforcement.
const PERMISSION_ROWS: { capability: string; cap: Capability }[] = [
  { capability: "Full overview dashboard (names, watchlist; others see counts only)", cap: "overview_full" },
  { capability: "Encode blotter / OCR assist", cap: "encode" },
  { capability: "Verify OCR-extracted records", cap: "verify" },
  { capability: "Blotter registry + record detail (Lupon: Under Mediation, Settled, CFA Issued only)", cap: "registry" },
  { capability: "Reveal masked sensitive fields (reason logged)", cap: "reveal" },
  { capability: "Update case status / referral (Lupon: Lupon statuses only)", cap: "update_status" },
  { capability: "De-identified hotspot map", cap: "heatmap" },
  { capability: "Export masked CSV (audit-logged)", cap: "export" },
  { capability: "Correct a locked entry (written reason required)", cap: "correct" },
  { capability: "Approve record voiding", cap: "void" },
  { capability: "Admin, audit trail, settings", cap: "admin" },
];

const PRIVACY_CONTROLS: { control: string; status: string; note: string }[] = [
  {
    control: "Encryption at rest",
    status: "PLANNED · Phase 4",
    note: "Not active in this prototype. Records sit unencrypted in browser storage.",
  },
  {
    control: "Access controls",
    status: "SIMULATED",
    note: "Role rules are enforced in the UI only. Production needs authenticated accounts and server-side checks.",
  },
  {
    control: "Audit logging",
    status: "ACTIVE",
    note: "Create, verify, reveal, export, void, access-denied and setting changes are logged.",
  },
  {
    control: "Retention and backup",
    status: "PLANNED",
    note: "Retention periods and backup procedures are not implemented yet.",
  },
];

export default function AdminAuditPage() {
  const {
    settings,
    toggleSetting,
    auditLogs,
    activeRole,
    setActiveRole,
    resetDemoData,
    entries,
    setReadiness,
    runBackup,
  } = useBiis();

  const [actionFilter, setActionFilter] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [auditSearch, setAuditSearch] = useState("");
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const auditActions = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.action))).sort(),
    [auditLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (actionFilter !== "ALL" && log.action !== actionFilter) return false;
      if (roleFilter !== "ALL" && log.role !== roleFilter) return false;
      if (!q) return true;
      return (
        log.actor.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, actionFilter, roleFilter, auditSearch]);

  const lastBackupLabel = new Date(settings.lastBackupAt).toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  const readinessKeys = Object.keys(READINESS_LABELS) as (keyof ReadinessChecklist)[];
  const readyForPilot = readinessKeys.every((k) => settings.readiness[k]);

  const isCaptain = activeRole === "captain";

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="swiss-grid-card p-6 border-t-4 border-t-brand-royal flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="swiss-label text-brand-royal">
            Governance, RBAC & Data Privacy Controls
          </span>
          <h1 className="font-display text-2xl font-bold text-brand-navy mt-0.5">
            Administration & RA 10173 Audit Trail
          </h1>
          <p className="text-xs text-brand-muted mt-1 max-w-2xl">
            Manage optional Barangay Malamig feature toggles, review role-based permission boundaries (Better Auth target), and inspect system audit logs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowResetConfirm(true)}
          className="h-9 px-3.5 bg-white hover:bg-brand-gray border border-brand-rule text-xs tabular-nums font-bold uppercase tracking-wider text-brand-muted hover:text-brand-navy inline-flex items-center gap-1.5 shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Dummy Seed ({entries.length})
        </button>
      </section>

      {/* Feature Toggles + RA 10173 Safeguard Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 swiss-grid-card p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-brand-rule">
            <div>
              <span className="swiss-label text-brand-navy">Barangay Captain Approvals</span>
              <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                Optional Module Feature Toggles
              </h2>
            </div>
            <Sliders className="w-4 h-4 text-brand-navy" />
          </div>

          {!isCaptain && (
            <div className="p-3 bg-[#FEF6E7] border border-[#D97706] text-xs text-[#92400E] flex items-center justify-between gap-2">
              <span>
                You are previewing as <strong>{ROLE_META[activeRole].label}</strong>. Switch to{" "}
                <strong>Barangay Captain / Admin</strong> to modify toggles.
              </span>
              <button
                type="button"
                onClick={() => setActiveRole("captain")}
                className="px-2.5 py-1 bg-brand-navy text-white tabular-nums text-[10px] font-bold uppercase shrink-0"
              >
                Switch to Captain
              </button>
            </div>
          )}

          <div className="divide-y divide-brand-rule">
            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-brand-navy">
                  Blotter Hotspot Map (Area-Level Counts)
                </p>
                <p className="text-xs text-brand-muted mt-0.5">
                  Enables the Barangay Malamig Leaflet incident density map (strictly anonymized; pending Punong Barangay approval).
                </p>
              </div>
              <button
                type="button"
                disabled={!isCaptain}
                onClick={() => toggleSetting("heatmapEnabled")}
                className={`h-9 px-4 tabular-nums text-xs font-bold uppercase tracking-wider border shrink-0 transition-colors disabled:opacity-50 ${
                  settings.heatmapEnabled
                    ? "bg-[#16A34A] text-white border-[#16A34A]"
                    : "bg-brand-gray text-brand-muted border-brand-rule"
                }`}
              >
                {settings.heatmapEnabled ? "ENABLED" : "DISABLED"}
              </button>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-brand-navy">
                  Optional Assisted OCR (Human-in-the-Loop)
                </p>
                <p className="text-xs text-brand-muted mt-0.5">
                  Shows the side-by-side Scan Form (OCR Assist) tool in the Encoder for filled or legacy handwritten blotters. Mandatory verification enforced.
                </p>
              </div>
              <button
                type="button"
                disabled={!isCaptain}
                onClick={() => toggleSetting("ocrEnabled")}
                className={`h-9 px-4 tabular-nums text-xs font-bold uppercase tracking-wider border shrink-0 transition-colors disabled:opacity-50 ${
                  settings.ocrEnabled
                    ? "bg-[#16A34A] text-white border-[#16A34A]"
                    : "bg-brand-gray text-brand-muted border-brand-rule"
                }`}
              >
                {settings.ocrEnabled ? "ENABLED" : "DISABLED"}
              </button>
            </div>
          </div>
        </div>

        {/* RA 10173 Safeguards Note */}
        <div className="lg:col-span-5 swiss-grid-card p-6 border-t-4 border-t-brand-royal space-y-3">
          <div className="flex items-center justify-between pb-3 border-b border-brand-rule">
            <div>
              <span className="swiss-label text-brand-royal">Data Privacy Act of 2012</span>
              <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                RA 10173 Technical Safeguards
              </h2>
            </div>
            <ShieldCheck className="w-4 h-4 text-brand-royal" />
          </div>

          <ul className="space-y-2 text-xs text-brand-navy">
            <li className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-brand-navy shrink-0 mt-0.5" />
              <span>Private internal admin console — no public citizen portal or unauthenticated lookup.</span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-brand-navy shrink-0 mt-0.5" />
              <span>No audio or voice-to-text recording anywhere in intake or case tracking.</span>
            </li>
            <li className="flex items-start gap-2">
              <Database className="w-3.5 h-3.5 text-brand-navy shrink-0 mt-0.5" />
              <span>Append-only finalized records; no hard deletes. Voiding requires documented reason and Captain approval.</span>
            </li>
          </ul>

          <div className="p-3 bg-brand-gray border border-brand-rule text-[11px] text-brand-muted leading-relaxed">
            <strong className="text-brand-navy">Compliance Note:</strong> Technical controls (RBAC, encryption, audit logging) support RA 10173 but do not by themselves constitute full legal compliance without Barangay Malamig administrative policies and privacy notices.
          </div>
        </div>
      </section>

      {/* Data Privacy + Deployment Readiness */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="swiss-grid-card p-6 border-t-4 border-t-brand-royal space-y-3">
          <div className="pb-3 border-b border-brand-rule">
            <span className="swiss-label text-brand-royal">RA 10173 · Control status</span>
            <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
              Data Privacy
            </h2>
          </div>
          <ul className="divide-y divide-brand-rule">
            {PRIVACY_CONTROLS.map((item) => (
              <li key={item.control} className="py-3 space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-sm font-bold text-brand-navy">{item.control}</span>
                  <span
                    className={`shrink-0 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border ${
                      item.status === "ACTIVE"
                        ? "bg-[#ECFDF3] text-[#166534] border-[#16A34A]"
                        : item.status === "SIMULATED"
                        ? "bg-brand-gray text-brand-navy border-brand-royal"
                        : "bg-[#FEF6E7] text-[#92400E] border-[#D97706]"
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="text-xs text-brand-muted leading-relaxed">{item.note}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="swiss-grid-card p-6 border-t-4 border-t-brand-royal space-y-3">
          <div className="pb-3 border-b border-brand-rule">
            <span className="swiss-label text-brand-royal">Captain only</span>
            <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
              Deployment Readiness
            </h2>
          </div>
          <div className="space-y-2">
            {readinessKeys.map((key) => (
              <label
                key={key}
                className="flex items-center gap-2.5 text-sm text-brand-navy cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={settings.readiness[key]}
                  disabled={!isCaptain}
                  onChange={(e) => setReadiness(key, e.target.checked)}
                  className="w-4 h-4 accent-brand-navy"
                />
                {READINESS_LABELS[key]}
              </label>
            ))}
          </div>
          <p
            role="status"
            className={`p-3 border text-xs font-bold uppercase tracking-wider ${
              readyForPilot
                ? "bg-[#ECFDF3] text-[#166534] border-[#16A34A]"
                : "bg-[#FEF6E7] text-[#92400E] border-[#D97706]"
            }`}
          >
            {readyForPilot
              ? "READY FOR CONTROLLED PILOT"
              : "Live-record processing: DEFERRED"}
          </p>
          <p className="text-[11px] text-brand-muted leading-relaxed">
            Every change to this checklist is written to the audit trail. Checking all three items does not enable live processing in this prototype.
          </p>
        </div>
      </section>

      {/* Backup and recovery (simulated) */}
      <section className="swiss-grid-card p-6 border-t-4 border-t-brand-royal space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-brand-rule">
          <div>
            <span className="swiss-label text-brand-royal">Simulated</span>
            <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
              Backup & Recovery
            </h2>
          </div>
          <button
            type="button"
            onClick={runBackup}
            disabled={!isCaptain}
            className="h-9 px-4 bg-brand-royal hover:bg-brand-navy disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider transition-colors"
          >
            Run backup (simulated)
          </button>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="swiss-label">Last backup (mock)</dt>
            <dd className="mt-1 font-bold text-brand-navy tabular-nums" role="status">
              {lastBackupLabel}
            </dd>
          </div>
          <div>
            <dt className="swiss-label">Recovery target</dt>
            <dd className="mt-1 font-bold text-brand-navy">Full restoration within 2 hours</dd>
          </div>
        </dl>
        <p className="p-3 bg-[#FEF6E7] border border-[#D97706] text-xs font-semibold text-[#92400E]">
          If the system is unavailable for more than 4 hours, use the paper blotter process.
        </p>
        <p className="text-[11px] text-brand-muted">
          Running a backup here only records an audit entry. No data is copied or sent anywhere.
        </p>
      </section>

      {/* RBAC Matrix */}
      <section className="swiss-grid-card overflow-hidden">
        <div className="px-6 py-4 border-b border-brand-rule">
          <span className="swiss-label">Access Boundaries (Prepared for Better Auth)</span>
          <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
            Role-Based Access Control Matrix
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-brand-navy text-white tabular-nums uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">System Capability</th>
                {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                  <th key={role} className="py-3 px-4 text-center">
                    {ROLE_META[role].short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-rule">
              {PERMISSION_ROWS.map((row, idx) => (
                <tr key={row.capability} className={idx % 2 === 1 ? "bg-brand-gray/50" : "bg-white"}>
                  <td className="py-3 px-4 font-medium text-brand-navy">{row.capability}</td>
                  {(["desk_officer", "lupon", "bantay_bayan", "captain"] as UserRole[]).map(
                    (role) => (
                      <td key={role} className="py-3 px-4 text-center">
                        {can(role, row.cap) ? (
                          <Check className="w-4 h-4 text-[#16A34A] mx-auto" />
                        ) : (
                          <X className="w-4 h-4 text-brand-rule mx-auto" />
                        )}
                      </td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Audit Trail */}
      <section className="swiss-grid-card overflow-hidden">
        <div className="px-6 py-4 border-b border-brand-rule flex items-center justify-between">
          <div>
            <span className="swiss-label">Immutable Activity Monitor</span>
            <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
              System Audit Log ({filteredLogs.length} of {auditLogs.length} events)
            </h2>
          </div>
          <span className="tabular-nums text-[11px] text-brand-muted">
            Newest First
          </span>
        </div>

        <div className="px-6 py-3 border-b border-brand-rule bg-brand-gray/50 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="audit-action" className="swiss-label block mb-1">
              Action
            </label>
            <select
              id="audit-action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="h-9 px-2 bg-white border border-brand-rule text-xs font-medium"
            >
              <option value="ALL">All actions</option>
              {auditActions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-role" className="swiss-label block mb-1">
              Role
            </label>
            <select
              id="audit-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-9 px-2 bg-white border border-brand-rule text-xs font-medium"
            >
              <option value="ALL">All roles</option>
              {(Object.keys(ROLE_META) as UserRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_META[r].label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-w-[180px]">
            <label htmlFor="audit-search" className="swiss-label block mb-1">
              Search
            </label>
            <input
              id="audit-search"
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Actor, record number or details"
              className="w-full h-9 px-3 bg-white border border-brand-rule text-xs"
            />
          </div>
          <p className="text-[11px] text-brand-muted basis-full">
            Audit entries are append-only. They cannot be edited or deleted, and a demo reset keeps them.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-brand-royal text-white tabular-nums uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Actor / Role</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Entity</th>
                <th className="py-2.5 px-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-rule">
              {filteredLogs.map((log, idx) => (
                <tr key={log.id} className={idx % 2 === 1 ? "bg-brand-gray/50" : "bg-white"}>
                  <td className="py-2.5 px-3 tabular-nums text-[11px] text-brand-muted whitespace-nowrap tabular-nums">
                    {log.timestamp.replace("T", " ").slice(0, 19)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="font-semibold text-brand-navy">{log.actor}</span>
                    <span className="ml-1.5 tabular-nums text-[10px] uppercase px-1.5 py-0.5 bg-brand-gray border border-brand-rule text-brand-navy">
                      {ROLE_META[log.role].short}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-[11px] font-bold text-brand-navy whitespace-nowrap">
                    {log.action}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-[11px] text-brand-muted whitespace-nowrap">
                    {log.entityId}
                  </td>
                  <td className="py-2.5 px-3 text-brand-navy whitespace-normal leading-snug">
                    {log.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reset confirmation (Captain only, audit-logged) */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => setShowResetConfirm(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
            className="relative bg-white w-full max-w-md border-t-4 border-t-[#DC2626] border border-brand-rule p-6 space-y-4 z-10"
          >
            <h3 id="reset-title" className="font-display text-base font-bold text-brand-navy">
              Reset demo data?
            </h3>
            <p className="text-xs text-brand-muted leading-relaxed">
              This restores the seeded dummy records and default settings. Records you encoded and any corrections will be removed. The audit trail is kept and this reset is logged.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setShowResetConfirm(false)}
                className="h-9 px-4 bg-white border border-brand-rule text-xs font-bold uppercase tracking-wider text-brand-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setShowResetConfirm(false);
                }}
                className="h-9 px-4 bg-[#DC2626] hover:bg-[#991B1B] text-white text-xs font-bold uppercase tracking-wider"
              >
                Reset demo data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
