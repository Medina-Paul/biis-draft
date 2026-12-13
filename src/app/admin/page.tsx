"use client";

import React from "react";
import {
  Check,
  Database,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import { ROLE_META, useBiis } from "@/components/BiisProvider";
import type { UserRole } from "@/lib/types";

const PERMISSION_ROWS = [
  {
    capability: "Encode & Print Physical Blotter Mirror",
    desk_officer: true,
    lupon: false,
    bantay_bayan: false,
    captain: true,
  },
  {
    capability: "Fuzzy Repeat-Offender Potential Match Search",
    desk_officer: true,
    lupon: true,
    bantay_bayan: false,
    captain: true,
  },
  {
    capability: "Log Lupon Hearings, Settlements & CFA",
    desk_officer: false,
    lupon: true,
    bantay_bayan: false,
    captain: true,
  },
  {
    capability: "View Anonymized Hotspot Map (Area Counts)",
    desk_officer: true,
    lupon: true,
    bantay_bayan: true,
    captain: true,
  },
  {
    capability: "Approve Record Voiding & Toggle Optional Modules",
    desk_officer: false,
    lupon: false,
    bantay_bayan: false,
    captain: true,
  },
  {
    capability: "Inspect Immutable RA 10173 Audit Trail",
    desk_officer: false,
    lupon: false,
    bantay_bayan: false,
    captain: true,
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
  } = useBiis();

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
          onClick={resetDemoData}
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
                        {row[role] ? (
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
              System Audit Log ({auditLogs.length} events)
            </h2>
          </div>
          <span className="tabular-nums text-[11px] text-brand-muted">
            Newest First
          </span>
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
              {auditLogs.map((log, idx) => (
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
    </div>
  );
}
