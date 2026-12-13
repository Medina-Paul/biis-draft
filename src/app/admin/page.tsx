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
      <section className="swiss-grid-card p-6 border-t-4 border-t-[#002366] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="swiss-label text-[#1E73BE]">
            Governance, RBAC & Data Privacy Controls
          </span>
          <h1 className="font-display text-2xl font-bold text-[#111318] mt-0.5">
            Administration & RA 10173 Audit Trail
          </h1>
          <p className="text-xs text-[#525866] mt-1 max-w-2xl">
            Manage optional Barangay Malamig feature toggles, review role-based permission boundaries (Better Auth target), and inspect system audit logs.
          </p>
        </div>

        <button
          type="button"
          onClick={resetDemoData}
          className="h-9 px-3.5 bg-white hover:bg-[#F5F6F8] border border-[#D8DCE3] text-xs font-mono font-bold uppercase tracking-wider text-[#525866] hover:text-[#111318] inline-flex items-center gap-1.5 shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Dummy Seed ({entries.length})
        </button>
      </section>

      {/* Feature Toggles + RA 10173 Safeguard Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 swiss-grid-card p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#D8DCE3]">
            <div>
              <span className="swiss-label text-[#002366]">Barangay Captain Approvals</span>
              <h2 className="font-display text-base font-bold text-[#111318] mt-0.5">
                Optional Module Feature Toggles
              </h2>
            </div>
            <Sliders className="w-4 h-4 text-[#002366]" />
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
                className="px-2.5 py-1 bg-[#002366] text-white font-mono text-[10px] font-bold uppercase shrink-0"
              >
                Switch to Captain
              </button>
            </div>
          )}

          <div className="divide-y divide-[#D8DCE3]">
            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-[#111318]">
                  Blotter Hotspot Map (Area-Level Counts)
                </p>
                <p className="text-xs text-[#525866] mt-0.5">
                  Enables the Barangay Malamig Leaflet incident density map (strictly anonymized; pending Punong Barangay approval).
                </p>
              </div>
              <button
                type="button"
                disabled={!isCaptain}
                onClick={() => toggleSetting("heatmapEnabled")}
                className={`h-9 px-4 font-mono text-xs font-bold uppercase tracking-wider border shrink-0 transition-colors disabled:opacity-50 ${
                  settings.heatmapEnabled
                    ? "bg-[#16A34A] text-white border-[#16A34A]"
                    : "bg-[#F5F6F8] text-[#525866] border-[#D8DCE3]"
                }`}
              >
                {settings.heatmapEnabled ? "ENABLED" : "DISABLED"}
              </button>
            </div>

            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-[#111318]">
                  Optional Assisted OCR (Human-in-the-Loop)
                </p>
                <p className="text-xs text-[#525866] mt-0.5">
                  Shows the side-by-side Scan Form (OCR Assist) tool in the Encoder for filled or legacy handwritten blotters. Mandatory verification enforced.
                </p>
              </div>
              <button
                type="button"
                disabled={!isCaptain}
                onClick={() => toggleSetting("ocrEnabled")}
                className={`h-9 px-4 font-mono text-xs font-bold uppercase tracking-wider border shrink-0 transition-colors disabled:opacity-50 ${
                  settings.ocrEnabled
                    ? "bg-[#16A34A] text-white border-[#16A34A]"
                    : "bg-[#F5F6F8] text-[#525866] border-[#D8DCE3]"
                }`}
              >
                {settings.ocrEnabled ? "ENABLED" : "DISABLED"}
              </button>
            </div>
          </div>
        </div>

        {/* RA 10173 Safeguards Note */}
        <div className="lg:col-span-5 swiss-grid-card p-6 border-t-4 border-t-[#1E73BE] space-y-3">
          <div className="flex items-center justify-between pb-3 border-b border-[#D8DCE3]">
            <div>
              <span className="swiss-label text-[#1E73BE]">Data Privacy Act of 2012</span>
              <h2 className="font-display text-base font-bold text-[#111318] mt-0.5">
                RA 10173 Technical Safeguards
              </h2>
            </div>
            <ShieldCheck className="w-4 h-4 text-[#1E73BE]" />
          </div>

          <ul className="space-y-2 text-xs text-[#111318]">
            <li className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-[#002366] shrink-0 mt-0.5" />
              <span>Private internal admin console — no public citizen portal or unauthenticated lookup.</span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-[#002366] shrink-0 mt-0.5" />
              <span>No audio or voice-to-text recording anywhere in intake or case tracking.</span>
            </li>
            <li className="flex items-start gap-2">
              <Database className="w-3.5 h-3.5 text-[#002366] shrink-0 mt-0.5" />
              <span>Append-only finalized records; no hard deletes. Voiding requires documented reason and Captain approval.</span>
            </li>
          </ul>

          <div className="p-3 bg-[#F5F6F8] border border-[#D8DCE3] text-[11px] text-[#525866] leading-relaxed">
            <strong className="text-[#111318]">Compliance Note:</strong> Technical controls (RBAC, encryption, audit logging) support RA 10173 but do not by themselves constitute full legal compliance without Barangay Malamig administrative policies and privacy notices.
          </div>
        </div>
      </section>

      {/* RBAC Matrix */}
      <section className="swiss-grid-card overflow-hidden">
        <div className="px-6 py-4 border-b border-[#D8DCE3]">
          <span className="swiss-label">Access Boundaries (Prepared for Better Auth)</span>
          <h2 className="font-display text-base font-bold text-[#111318] mt-0.5">
            Role-Based Access Control Matrix
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#002366] text-white font-mono uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">System Capability</th>
                {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
                  <th key={role} className="py-3 px-4 text-center">
                    {ROLE_META[role].short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {PERMISSION_ROWS.map((row, idx) => (
                <tr key={row.capability} className={idx % 2 === 1 ? "bg-[#F7F8FA]" : "bg-white"}>
                  <td className="py-3 px-4 font-medium text-[#111318]">{row.capability}</td>
                  {(["desk_officer", "lupon", "bantay_bayan", "captain"] as UserRole[]).map(
                    (role) => (
                      <td key={role} className="py-3 px-4 text-center">
                        {row[role] ? (
                          <Check className="w-4 h-4 text-[#16A34A] mx-auto" />
                        ) : (
                          <X className="w-4 h-4 text-[#CBD5E1] mx-auto" />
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
        <div className="px-6 py-4 border-b border-[#D8DCE3] flex items-center justify-between">
          <div>
            <span className="swiss-label">Immutable Activity Monitor</span>
            <h2 className="font-display text-base font-bold text-[#111318] mt-0.5">
              System Audit Log ({auditLogs.length} events)
            </h2>
          </div>
          <span className="font-mono text-[11px] text-[#525866]">
            Newest First
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#1E73BE] text-white font-mono uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Actor / Role</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Entity</th>
                <th className="py-2.5 px-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {auditLogs.map((log, idx) => (
                <tr key={log.id} className={idx % 2 === 1 ? "bg-[#F7F8FA]" : "bg-white"}>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#525866] whitespace-nowrap tabular-nums">
                    {log.timestamp.replace("T", " ").slice(0, 19)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="font-semibold text-[#111318]">{log.actor}</span>
                    <span className="ml-1.5 font-mono text-[10px] uppercase px-1.5 py-0.5 bg-[#F5F6F8] border border-[#D8DCE3] text-[#002366]">
                      {ROLE_META[log.role].short}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] font-bold text-[#002366] whitespace-nowrap">
                    {log.action}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#525866] whitespace-nowrap">
                    {log.entityId}
                  </td>
                  <td className="py-2.5 px-3 text-[#111318] whitespace-normal leading-snug">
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
