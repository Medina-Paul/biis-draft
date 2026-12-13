"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  FilePlus2,
  MapPin,
  Printer,
  ShieldAlert,
} from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { StatusBadge, TrackBadge } from "@/components/StatusBadge";
import { computeRepeatRespondents } from "@/lib/fuzzy-match";
import { downloadBlotterCsv } from "@/lib/export-csv";
import { BARANGAY_INFO } from "@/lib/malamig-zones";

function getMonthKey(dateStr: string) {
  return dateStr.slice(0, 7); // YYYY-MM
}

function formatMonthLabel(key: string) {
  const [y, m] = key.split("-");
  const date = new Date(Number(y), Number(m) - 1, 1);
  return date.toLocaleString("en-PH", { month: "short", year: "numeric" });
}

export default function DashboardPage() {
  const { entries, settings, recordAudit } = useBiis();
  const [selectedMonth, setSelectedMonth] = useState<string>("ALL");

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => set.add(getMonthKey(e.dateFiled)));
    return Array.from(set).sort().reverse();
  }, [entries]);

  const scopedEntries = useMemo(() => {
    const activeSet = entries.filter((e) => e.status !== "Voided");
    if (selectedMonth === "ALL") return activeSet;
    return activeSet.filter((e) => getMonthKey(e.dateFiled) === selectedMonth);
  }, [entries, selectedMonth]);

  const stats = useMemo(() => {
    const total = scopedEntries.length;
    const active = scopedEntries.filter(
      (e) => e.status === "Active" || e.status === "Under Mediation"
    ).length;
    const luponPending = scopedEntries.filter(
      (e) => e.triageTrack === "Lupon" && ["Active", "Under Mediation"].includes(e.status)
    ).length;
    const pnpEndorsed = scopedEntries.filter(
      (e) => e.triageTrack === "PNP Endorsement"
    ).length;
    const externalRef = scopedEntries.filter(
      (e) => !e.withinJurisdiction || e.triageTrack === "External Referral"
    ).length;
    const settled = scopedEntries.filter(
      (e) => e.status === "Settled" || e.status === "Closed"
    ).length;

    return { total, active, luponPending, pnpEndorsed, externalRef, settled };
  }, [scopedEntries]);

  const repeatRespondents = useMemo(
    () => computeRepeatRespondents(entries.filter((e) => e.status !== "Voided")),
    [entries]
  );

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of scopedEntries) {
      map.set(e.natureOfComplaint, (map.get(e.natureOfComplaint) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);
  }, [scopedEntries]);

  const monthlyTrend = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries.filter((item) => item.status !== "Voided")) {
      const key = getMonthKey(e.dateFiled);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, count]) => ({ month, label: formatMonthLabel(month), count }));
  }, [entries]);

  const zoneTop = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of scopedEntries) {
      if (!e.withinJurisdiction) continue;
      map.set(e.locationZone, (map.get(e.locationZone) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([zone, count]) => ({ zone, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }, [scopedEntries]);

  const maxCategory = categoryBreakdown[0]?.count ?? 1;
  const maxMonth = Math.max(...monthlyTrend.map((m) => m.count), 1);

  const handleExportMonthly = () => {
    const label = selectedMonth === "ALL" ? "all-records" : selectedMonth;
    downloadBlotterCsv(scopedEntries, `BIIS-Malamig-Summary-${label}.csv`);
    recordAudit(
      "EXPORT_REPORT",
      `summary-${label}`,
      `Exported ${scopedEntries.length} blotter records to CSV (${label}).`
    );
  };

  const handlePrintSummary = () => {
    recordAudit(
      "PRINT_EXTRACT",
      `monthly-summary-${selectedMonth}`,
      `Printed Monthly Blotter Summary (${selectedMonth}).`
    );
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Brand Hero Banner */}
      <section className="relative isolate overflow-hidden border border-brand-navy bg-brand-navy p-6 sm:p-8 print:border-0 print:bg-white">
        <Image
          src="/brand/building.jpg"
          alt=""
          aria-hidden="true"
          fill
          sizes="100vw"
          quality={75}
          priority
          className="-z-20 object-cover object-right no-print"
          style={{ filter: "saturate(.55)" }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 no-print"
          style={{
            background:
              "linear-gradient(90deg, rgba(23,36,93,.93) 0%, rgba(23,36,93,.80) 45%, rgba(23,36,93,.66) 100%)",
          }}
        />

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <p className="tabular-nums text-[11px] uppercase tracking-[0.16em] text-brand-gold font-bold print:text-black">
              {BARANGAY_INFO.name} · {BARANGAY_INFO.city}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight mt-1 print:text-black">
              Blotter Operations & Monthly Summary
            </h1>
            <p className="text-sm text-white/90 mt-1 max-w-2xl print:text-black">
              Digital record oversight complementing the physical spiral-bound Barangay Malamig Blotter Form.
              All figures reflect dummy test records for system evaluation.
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 no-print">
            <select
              aria-label="Filter summary by month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-9 px-3 bg-white border border-white text-xs tabular-nums font-semibold text-brand-navy whitespace-nowrap"
            >
              <option value="ALL">ALL MONTHS ({entries.length})</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m).toUpperCase()}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportMonthly}
              className="h-9 inline-flex items-center gap-1.5 px-3 bg-transparent hover:bg-white/10 border border-white text-white text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              onClick={handlePrintSummary}
              className="h-9 inline-flex items-center gap-1.5 px-3 bg-brand-royal hover:bg-brand-navy border border-white/40 text-white text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Summary
            </button>
          </div>
        </div>
      </section>

      {/* Swiss KPI Matrix (Hairline Divided) */}
      <section className="grid grid-cols-2 lg:grid-cols-6 border-t border-l border-brand-rule bg-white">
        {[
          {
            code: "01",
            label: "Total Blotters",
            value: stats.total,
            sub: selectedMonth === "ALL" ? "Cumulative registry" : formatMonthLabel(selectedMonth),
            accent: "border-t-brand-royal",
          },
          {
            code: "02",
            label: "Active / Open",
            value: stats.active,
            sub: "Awaiting resolution",
            accent: "border-t-brand-navy",
          },
          {
            code: "03",
            label: "Pending Lupon",
            value: stats.luponPending,
            sub: "Katarungang Pambarangay",
            accent: "border-t-[#D97706]",
          },
          {
            code: "04",
            label: "PNP Endorsed",
            value: stats.pnpEndorsed,
            sub: "Severe / Unknown suspects",
            accent: "border-t-[#C24470]",
          },
          {
            code: "05",
            label: "External Referrals",
            value: stats.externalRef,
            sub: "Non-resident respondents",
            accent: "border-t-brand-muted",
          },
          {
            code: "06",
            label: "Repeat Flags",
            value: repeatRespondents.length,
            sub: "Auto-matched names",
            accent: "border-t-[#DC2626]",
          },
        ].map((kpi) => (
          <div
            key={kpi.code}
            className={`p-4 xl:p-5 border-r border-b border-brand-rule border-t-4 ${kpi.accent} flex flex-col justify-between`}
          >
            <div className="flex items-start justify-between gap-1 min-h-[2rem]">
              <span className="swiss-label leading-tight">{kpi.label}</span>
              <span className="tabular-nums text-[10px] text-brand-muted shrink-0">{kpi.code}</span>
            </div>
            <p className="tabular-nums text-4xl font-bold text-brand-navy tabular-nums mt-3">
              {String(kpi.value).padStart(2, "0")}
            </p>
            <p className="text-[11px] text-brand-muted mt-2 leading-tight min-h-[2rem]">
              {kpi.sub}
            </p>
          </div>
        ))}
      </section>

      {/* Analytical Row: Category Bars + Monthly Volume + Repeat Watchlist */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Nature of Complaint Breakdown */}
        <div className="lg:col-span-5 swiss-grid-card p-6">
          <div className="flex items-center justify-between pb-3 border-b border-brand-rule">
            <div>
              <span className="swiss-label">Distribution</span>
              <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                Incidents by Nature of Complaint
              </h2>
            </div>
            <span className="tabular-nums text-xs text-brand-muted tabular-nums">
              N = {stats.total}
            </span>
          </div>

          <div className="mt-5 space-y-3.5">
            {categoryBreakdown.map((item) => {
              const pct = Math.round((item.count / maxCategory) * 100);
              return (
                <div key={item.name}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-brand-navy">{item.name}</span>
                    <span className="tabular-nums font-bold text-brand-navy tabular-nums">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2.5 bg-brand-gray w-full overflow-hidden">
                    <div
                      className="h-full bg-brand-royal"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {categoryBreakdown.length === 0 && (
              <p className="text-sm text-brand-muted">No entries in selected period.</p>
            )}
          </div>
        </div>

        {/* Monthly Trend + Top Area Counts */}
        <div className="lg:col-span-4 swiss-grid-card p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-brand-rule">
              <div>
                <span className="swiss-label">Timeline</span>
                <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                  Monthly Blotter Volume
                </h2>
              </div>
              <span className="tabular-nums text-[11px] text-brand-muted">2026</span>
            </div>

            <div className="mt-6 grid grid-cols-4 gap-3 items-end h-32 pt-2">
              {monthlyTrend.map((m) => {
                const heightPct = Math.max(18, Math.round((m.count / maxMonth) * 100));
                const isSelected = selectedMonth === m.month;
                return (
                  <button
                    key={m.month}
                    type="button"
                    onClick={() =>
                      setSelectedMonth((prev) => (prev === m.month ? "ALL" : m.month))
                    }
                    className="flex flex-col items-center justify-end h-full group"
                    title={`Filter to ${m.label}`}
                  >
                    <span className="tabular-nums text-xs font-bold text-brand-navy tabular-nums mb-1.5">
                      {m.count}
                    </span>
                    <div
                      className={`w-full transition-colors ${
                        isSelected
                          ? "bg-[#C24470]"
                          : "bg-brand-navy group-hover:bg-brand-royal"
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="tabular-nums text-[10px] uppercase text-brand-muted mt-2">
                      {m.label.split(" ")[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Top Barangay Malamig Areas */}
          <div className="pt-4 border-t border-brand-rule">
            <div className="flex items-center justify-between mb-3">
              <span className="swiss-label">Top Incident Zones (Area Counts Only)</span>
              {settings.heatmapEnabled && (
                <Link
                  href="/heatmap"
                  className="inline-flex items-center gap-1 tabular-nums text-[11px] font-bold text-brand-royal hover:underline no-print"
                >
                  Map <MapPin className="w-3 h-3" />
                </Link>
              )}
            </div>
            <div className="divide-y divide-brand-rule">
              {zoneTop.map((z, idx) => (
                <div
                  key={z.zone}
                  className="py-2 flex items-center justify-between text-xs gap-2"
                >
                  <span className="truncate text-brand-navy">
                    <span className="tabular-nums text-brand-muted mr-2">0{idx + 1}</span>
                    {z.zone}
                  </span>
                  <span className="tabular-nums font-bold px-2 py-0.5 bg-brand-gray border border-brand-rule text-brand-navy tabular-nums shrink-0">
                    {z.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Repeat-Offender Watchlist */}
        <div className="lg:col-span-3 swiss-grid-card p-6 border-t-4 border-t-[#DC2626] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-brand-rule">
              <div>
                <span className="swiss-label text-[#DC2626]">Auto-Flag Engine</span>
                <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                  Repeat Respondents
                </h2>
              </div>
              <ShieldAlert className="w-4 h-4 text-[#DC2626]" />
            </div>

            <p className="text-[11px] text-brand-muted mt-3 leading-relaxed">
              Fuzzy name clusters flagged for desk officer review (never auto-merged).
            </p>

            <div className="mt-4 divide-y divide-brand-rule">
              {repeatRespondents.map((cluster) => (
                <div key={cluster.canonicalName} className="py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-brand-navy">
                        {cluster.canonicalName}
                      </p>
                      {cluster.variants.length > 1 && (
                        <p className="tabular-nums text-[10px] text-brand-muted mt-0.5">
                          Variants: {cluster.variants.join(" / ")}
                        </p>
                      )}
                    </div>
                    <span className="tabular-nums text-xs font-bold px-2 py-0.5 bg-[#FEF2F2] text-[#991B1B] border border-[#DC2626] tabular-nums shrink-0">
                      {cluster.entries.length}x
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-[#92400E] font-medium">
                      {cluster.pendingCount > 0
                        ? `${cluster.pendingCount} pending/active`
                        : "All prior resolved"}
                    </span>
                    <Link
                      href={`/blotter?q=${encodeURIComponent(cluster.canonicalName)}`}
                      className="tabular-nums text-[11px] font-bold text-brand-royal hover:underline no-print"
                    >
                      Inspect →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Link
            href="/blotter/new"
            className="mt-4 w-full py-2.5 px-3 bg-brand-gray hover:bg-brand-navy hover:text-white border border-brand-navy text-brand-navy text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors no-print"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Encode Physical Form
          </Link>
        </div>
      </section>

      {/* Recent Blotter Entries Table */}
      <section className="swiss-grid-card overflow-hidden">
        <div className="px-6 py-4 bg-white border-b border-brand-rule flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="swiss-label">Latest Encoded Records</span>
            <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
              Recent Blotter Activity
            </h2>
          </div>
          <Link
            href="/blotter"
            className="inline-flex items-center gap-1 tabular-nums text-xs font-bold uppercase tracking-wider text-brand-royal hover:text-brand-navy no-print"
          >
            Open Full Registry ({entries.length})
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-brand-royal text-white text-[11px] tabular-nums uppercase tracking-wider">
                <th className="py-3 px-4 font-bold">Entry No.</th>
                <th className="py-3 px-4 font-bold">Date Filed</th>
                <th className="py-3 px-4 font-bold">Complainant</th>
                <th className="py-3 px-4 font-bold">Respondent</th>
                <th className="py-3 px-4 font-bold">Nature</th>
                <th className="py-3 px-4 font-bold">Triage</th>
                <th className="py-3 px-4 font-bold">Status</th>
                <th className="py-3 px-4 font-bold text-right no-print">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-rule text-sm">
              {scopedEntries.slice(0, 8).map((entry, idx) => {
                const isRepeat = repeatRespondents.some((r) =>
                  r.entries.some((re) => re.id === entry.id)
                );
                return (
                  <tr
                    key={entry.id}
                    className={`${
                      idx % 2 === 1 ? "bg-brand-gray/50" : "bg-white"
                    } hover:bg-brand-gray transition-colors`}
                  >
                    <td className="py-3 px-4 tabular-nums text-xs font-bold text-brand-navy whitespace-nowrap">
                      {entry.entryNo}
                      <span className="block text-[10px] font-normal text-brand-muted">
                        {entry.logbookRef}
                      </span>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-xs text-brand-muted whitespace-nowrap tabular-nums">
                      {entry.dateFiled}
                    </td>
                    <td className="py-3 px-4 font-medium text-brand-navy">
                      {entry.complainantName}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={
                            entry.isUnidentified
                              ? "tabular-nums text-xs font-bold text-[#9B1C48]"
                              : "font-medium text-brand-navy"
                          }
                        >
                          {entry.respondentName}
                        </span>
                        {isRepeat && (
                          <span
                            title="Repeat Respondent Flag"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] tabular-nums font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" />
                            REPEAT
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-brand-navy">
                      {entry.natureOfComplaint}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <TrackBadge track={entry.triageTrack} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusBadge status={entry.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap no-print">
                      <Link
                        href={`/blotter/${entry.id}`}
                        className="tabular-nums text-xs font-bold text-brand-royal hover:text-brand-navy underline-offset-4 hover:underline"
                      >
                        OPEN →
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
