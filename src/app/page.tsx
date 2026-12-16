"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Download,
  MapPin,
  Printer,
  RefreshCw,
} from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { formatClock, useDashboardSnapshot } from "@/components/useDashboardSnapshot";
import { useAuditOnPrint } from "@/components/useAuditOnPrint";
import {
  BlotterStatusCell,
  BlotterStatusPill,
  BlotterViewLink,
  formatReadableDate,
  getNonRedundantTrackMeta,
  getPrimaryStatusMeta,
} from "@/components/BlotterTablePrimitives";
import {
  AnalyticsCard,
  VerticalBarChart,
  type VerticalBarItem,
} from "@/components/OverviewAnalyticsCard";
import { computeRepeatRespondents } from "@/lib/fuzzy-match";
import { BARANGAY_INFO } from "@/lib/malamig-zones";
import { can } from "@/lib/permissions";
import {
  assessDataQuality,
  computeThresholdFlags,
  computeTimeOfDay,
  PROVISIONAL_THRESHOLD_PERCENT,
} from "@/lib/analytics";

function getMonthKey(dateStr: string) {
  return dateStr.slice(0, 7); // YYYY-MM
}

function formatMonthLabel(key: string) {
  const [y, m] = key.split("-");
  const date = new Date(Number(y), Number(m) - 1, 1);
  return date.toLocaleString("en-PH", { month: "short", year: "numeric" });
}

const TIME_BUCKET_READABLE = [
  "12 AM – 4 AM",
  "4 AM – 8 AM",
  "8 AM – 12 PM",
  "12 PM – 4 PM",
  "4 PM – 8 PM",
  "8 PM – 12 AM",
] as const;

export default function DashboardPage() {
  const { entries: allEntries, settings, activeRole, repeatRespondentCount, setThreshold } = useBiis();
  // Verified records only, recomputed from the store every 60 seconds (or on demand).
  const snapshot = useDashboardSnapshot();
  const entries = snapshot.entries;
  const pendingVerificationCount = snapshot.pending;
  const fullView = can(activeRole, "overview_full");
  const canExport = can(activeRole, "export");
  const canOpenMap = can(activeRole, "heatmap");
  const canEditThreshold = can(activeRole, "admin");
  const [selectedMonth, setSelectedMonth] = useState<string>("ALL");
  const [ruleCount, setRuleCount] = useState(String(settings.threshold.count));
  const [ruleDays, setRuleDays] = useState(String(settings.threshold.days));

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
  const repeatFlagCount =
    activeRole === "bantay_bayan" && repeatRespondentCount !== null
      ? repeatRespondentCount
      : repeatRespondents.length;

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
      .slice(0, 5);
  }, [scopedEntries]);

  const allCategories = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of scopedEntries) {
      map.set(e.natureOfComplaint, (map.get(e.natureOfComplaint) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [scopedEntries]);

  const timeOfDay = useMemo(() => computeTimeOfDay(scopedEntries), [scopedEntries]);

  const quality = useMemo(() => assessDataQuality(entries), [entries]);

  const thresholdFlags = useMemo(
    () => computeThresholdFlags(entries, settings.threshold),
    [entries, settings.threshold]
  );
  const flaggedZones = useMemo(
    () => new Set(thresholdFlags.map((f) => f.zone)),
    [thresholdFlags]
  );

  const maxCategory = categoryBreakdown[0]?.count ?? 1;

  // Monthly chart metadata & bars (always single row, year shown when multiple years exist)
  const monthlyYears = useMemo(() => {
    const years = Array.from(new Set(monthlyTrend.map((m) => m.month.slice(0, 4)))).sort();
    return years;
  }, [monthlyTrend]);
  const monthlyMetaLabel =
    monthlyYears.length === 0
      ? "—"
      : monthlyYears.length === 1
      ? monthlyYears[0]
      : `${monthlyYears[0]}–${monthlyYears[monthlyYears.length - 1]}`;
  const showYearSubLabel = monthlyYears.length > 1;
  const latestMonthKey = monthlyTrend[monthlyTrend.length - 1]?.month ?? "";

  const monthlyBarItems = useMemo<VerticalBarItem[]>(
    () =>
      monthlyTrend.map((m) => {
        const [monthShort, yearStr] = m.label.split(" ");
        return {
          id: m.month,
          label: monthShort || m.label,
          subLabel: showYearSubLabel ? yearStr : undefined,
          value: m.count,
          tooltip: `${m.label} — ${m.count} ${m.count === 1 ? "incident" : "incidents"} (click to filter)`,
          highlighted: m.month === latestMonthKey,
          selected: selectedMonth === m.month,
        };
      }),
    [monthlyTrend, showYearSubLabel, latestMonthKey, selectedMonth]
  );

  // Time-of-day chart bars + peak caption
  const peakTimeBucket = useMemo(() => {
    let peakIdx = -1;
    let peakVal = 0;
    timeOfDay.forEach((b, i) => {
      if (b.count > peakVal) {
        peakVal = b.count;
        peakIdx = i;
      }
    });
    return { index: peakIdx, count: peakVal };
  }, [timeOfDay]);

  const timeOfDayBarItems = useMemo<VerticalBarItem[]>(
    () =>
      timeOfDay.map((bucket, i) => {
        const shortAxis = `${String(i * 4).padStart(2, "0")}–${String((i + 1) * 4).padStart(2, "0")}`;
        return {
          id: bucket.label,
          label: shortAxis,
          value: bucket.count,
          tooltip: `${TIME_BUCKET_READABLE[i]} (${bucket.label}) — ${bucket.count} ${
            bucket.count === 1 ? "incident" : "incidents"
          }`,
          highlighted: peakTimeBucket.index === i && bucket.count > 0,
        };
      }),
    [timeOfDay, peakTimeBucket]
  );

  const handleExportMonthly = () => {
    if (!canExport) return;
    const params = new URLSearchParams({ verifiedOnly: "true" });
    if (selectedMonth !== "ALL") params.set("month", selectedMonth);
    window.location.href = `/api/export/csv?${params.toString()}`;
  };

  const monthLabel = selectedMonth === "ALL" ? "All months" : formatMonthLabel(selectedMonth);

  // The audit entry is written when the browser starts printing (button or Ctrl+P).
  useAuditOnPrint(
    `monthly-summary-${selectedMonth}`,
    `Printed de-identified monthly summary (${monthLabel}).`
  );

  const handlePrintSummary = () => {
    window.print();
  };

  const handleSaveThreshold = () => {
    const count = Number.parseInt(ruleCount, 10);
    const days = Number.parseInt(ruleDays, 10);
    if (Number.isNaN(count) || Number.isNaN(days)) return;
    setThreshold(count, days);
    setRuleCount(String(Math.min(50, Math.max(1, count))));
    setRuleDays(String(Math.min(365, Math.max(1, days))));
  };

  return (
    <>
    <div className="space-y-6 no-print">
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
            <p className="text-xs font-semibold text-white mt-2 max-w-2xl print:text-black">
              Decision-support only. Based on verified records. Barangay officials decide on actions.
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

            {canExport && (
              <button
                type="button"
                onClick={handleExportMonthly}
                className="h-9 inline-flex items-center gap-1.5 px-3 bg-transparent hover:bg-white/10 border border-white text-white text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            )}

            <button
              type="button"
              onClick={handlePrintSummary}
              className="h-9 inline-flex items-center gap-1.5 px-3 bg-brand-royal hover:bg-brand-navy border border-white/40 text-white text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print monthly summary
            </button>
          </div>
        </div>
      </section>

      {/* Verification notice: only Verified records are counted below */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs leading-5 text-brand-muted mb-4">
        <span>
          <span className="font-bold text-brand-navy tabular-nums">
            Pending verification: {pendingVerificationCount}
          </span>{" "}
          · Figures below count Verified records only.
          {!fullView && " Counts-only view for your role."}
        </span>
        <span className="tabular-nums" role="status">
          Last refreshed:{" "}
          <span className="font-bold text-brand-navy">{formatClock(snapshot.refreshedAt)}</span>{" "}
          (auto every 60 s)
        </span>
        <button
          type="button"
          onClick={snapshot.refresh}
          className="shrink-0 px-2.5 py-1 inline-flex items-center gap-1.5 bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-[11px] leading-4 font-bold uppercase tracking-wider"
        >
          <RefreshCw className="w-3 h-3" />
          Refresh
        </button>
        {quality.provisional && (
          <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-[#FEF6E7] text-[#92400E] border border-[#D97706]">
            PROVISIONAL · data quality {quality.percent}%
          </span>
        )}
      </div>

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
            value: repeatFlagCount,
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

      {/* Six Analytics Cards (Uniform 12-Column Grid: 4+4+4 Desktop, 2-per-row Tablet, 1-per-row Mobile) */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-6 items-stretch">
        {/* 1. Distribution: Incidents by Nature of Complaint */}
        <div className={fullView ? "xl:col-span-4" : "xl:col-span-6"}>
          <AnalyticsCard
            category="Distribution"
            title="Incidents by Nature of Complaint"
            meta={`N = ${stats.total}`}
          >
            {categoryBreakdown.length === 0 ? (
              <p className="text-sm text-brand-muted my-auto text-center py-8">
                No entries in selected period.
              </p>
            ) : (
              <div className="space-y-3">
                {categoryBreakdown.map((item, idx) => {
                  const widthPct = Math.max(4, Math.round((item.count / maxCategory) * 100));
                  const sharePct =
                    stats.total > 0 ? Math.round((item.count / stats.total) * 100) : 0;
                  return (
                    <div key={item.name} className="space-y-1.5 min-h-[36px]">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span
                          className="font-medium text-brand-navy truncate min-w-0"
                          title={item.name}
                        >
                          {item.name}
                        </span>
                        <span className="tabular-nums shrink-0 text-right whitespace-nowrap">
                          <span className="font-semibold text-brand-navy">{item.count}</span>
                          <span className="text-brand-muted"> · {sharePct}%</span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 w-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            idx === 0 ? "bg-brand-navy" : "bg-brand-royal/75"
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </AnalyticsCard>
        </div>

        {/* 2. Timeline: Monthly Blotter Volume + Compact Top Incident Zones */}
        <div className={fullView ? "xl:col-span-4" : "xl:col-span-6"}>
          <AnalyticsCard
            category="Timeline"
            title="Monthly Blotter Volume"
            meta={monthlyMetaLabel}
          >
            <VerticalBarChart
              items={monthlyBarItems}
              ariaLabel={`Monthly blotter volume: ${monthlyTrend
                .map((m) => `${m.label} ${m.count}`)
                .join(", ")}`}
              onSelect={(monthId) =>
                setSelectedMonth((prev) => (prev === monthId ? "ALL" : monthId))
              }
              emptyMessage="No monthly records available."
            />

            {/* Compact Ranked Top Incident Zones */}
            <div className="mt-5 pt-4 border-t border-brand-rule flex-1 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                  Top Incident Zones
                </span>
                {settings.heatmapEnabled && canOpenMap && (
                  <Link
                    href="/heatmap"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-royal hover:text-brand-navy transition-colors no-print"
                  >
                    <span>Map</span>
                    <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>

              {zoneTop.length === 0 ? (
                <p className="text-xs text-brand-muted py-3">No in-jurisdiction incidents.</p>
              ) : (
                <ol className="divide-y divide-brand-rule/70">
                  {zoneTop.map((z, idx) => {
                    const isFlagged = flaggedZones.has(z.zone);
                    return (
                      <li
                        key={z.zone}
                        className="h-9 flex items-center justify-between gap-2.5 text-xs"
                      >
                        <span className="tabular-nums text-brand-muted w-5 shrink-0">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span
                          className="text-[13px] text-brand-navy truncate min-w-0 flex-1"
                          title={z.zone}
                        >
                          {z.zone}
                        </span>
                        {isFlagged && (
                          <span
                            title={`Threshold reached (${settings.threshold.count}+ incidents in ${settings.threshold.days} days)`}
                            aria-label="Threshold reached"
                            className="text-amber-500 shrink-0"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <span className="tabular-nums font-semibold text-brand-navy w-7 text-right shrink-0">
                          {z.count}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </AnalyticsCard>
        </div>

        {/* 3. Auto-Flag Engine: Repeat Respondents (Captain / full view only) */}
        {fullView && (
          <div className="xl:col-span-4">
            <AnalyticsCard
              category="Auto-Flag Engine"
              title="Repeat Respondents"
              subtitle="Fuzzy name clusters flagged for desk officer review (never auto-merged)."
              meta={`${repeatRespondents.length} flagged`}
            >
              {repeatRespondents.length === 0 ? (
                <p className="text-sm text-brand-muted my-auto text-center py-8">
                  No repeat respondent clusters detected.
                </p>
              ) : (
                <div className="max-h-[340px] overflow-y-auto divide-y divide-brand-rule/80 -mx-1 px-1">
                  {repeatRespondents.map((cluster) => (
                    <div
                      key={cluster.canonicalName}
                      className="min-h-[64px] py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p
                          className="text-sm font-semibold text-brand-navy truncate leading-snug"
                          title={cluster.canonicalName}
                        >
                          {cluster.canonicalName}
                        </p>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium whitespace-nowrap shrink-0">
                            {cluster.pendingCount > 0
                              ? `${cluster.pendingCount} pending/active`
                              : "All resolved"}
                          </span>
                          {cluster.variants.length > 1 && (
                            <span
                              className="text-xs text-brand-muted truncate min-w-0"
                              title={`Variants: ${cluster.variants.join(" / ")}`}
                            >
                              Variants: {cluster.variants.join(" / ")}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 text-[11px] font-semibold tabular-nums whitespace-nowrap">
                          {cluster.entries.length} cases
                        </span>
                        <Link
                          href={`/blotter?q=${encodeURIComponent(cluster.canonicalName)}`}
                          className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-royal hover:text-brand-navy transition-colors whitespace-nowrap no-print"
                        >
                          <span>Inspect</span>
                          <ArrowRight className="w-3 h-3" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </AnalyticsCard>
          </div>
        )}

        {/* 4. Pattern: Incidents by Time of Day */}
        <div className="xl:col-span-4">
          <AnalyticsCard
            category="Pattern"
            title="Incidents by Time of Day"
            subtitle={`4-hour buckets · ${monthLabel}`}
            meta={`N = ${scopedEntries.length}`}
          >
            <VerticalBarChart
              items={timeOfDayBarItems}
              ariaLabel={`Incidents by time of day: ${timeOfDay
                .map((b) => `${b.label} ${b.count}`)
                .join(", ")}`}
              emptyMessage="No time-of-day data available."
            />

            <div className="mt-auto pt-4 border-t border-brand-rule flex items-center justify-between gap-2 text-xs">
              {peakTimeBucket.index >= 0 ? (
                <>
                  <span className="text-brand-muted">
                    Peak:{" "}
                    <strong className="font-semibold text-brand-navy">
                      {TIME_BUCKET_READABLE[peakTimeBucket.index]}
                    </strong>
                  </span>
                  <span className="tabular-nums font-medium text-brand-muted">
                    ({peakTimeBucket.count}{" "}
                    {peakTimeBucket.count === 1 ? "incident" : "incidents"})
                  </span>
                </>
              ) : (
                <span className="text-brand-muted">No incidents recorded in this period.</span>
              )}
            </div>
          </AnalyticsCard>
        </div>

        {/* 5. Rule-Based Flags: Threshold Flags */}
        <div className="xl:col-span-4">
          <AnalyticsCard
            category="Rule-Based Flags"
            title="Threshold Flags"
            subtitle={`Rule: ${settings.threshold.count}+ incidents in the same zone within ${settings.threshold.days} days.`}
            meta={`${thresholdFlags.length} active`}
          >
            <div className="flex-1 min-h-0">
              {thresholdFlags.length === 0 ? (
                <p className="text-sm text-brand-muted py-4">
                  No zone has reached the current threshold.
                </p>
              ) : (
                <ul className="max-h-[168px] overflow-y-auto divide-y divide-brand-rule/80 -mx-1 px-1">
                  {thresholdFlags.map((flag) => (
                    <li
                      key={flag.zone}
                      className="h-10 flex items-center justify-between gap-2.5 text-xs"
                    >
                      <span
                        className="text-[13px] font-medium text-brand-navy truncate min-w-0 flex-1"
                        title={flag.zone}
                      >
                        {flag.zone}
                      </span>
                      <span className="tabular-nums font-semibold text-brand-navy w-6 text-right shrink-0">
                        {flag.count}
                      </span>
                      <span
                        title={`Threshold reached: ${flag.count} incidents within ${settings.threshold.days} days`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] font-semibold whitespace-nowrap shrink-0"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                        Flagged
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {canEditThreshold && (
              <div className="mt-5 pt-4 border-t border-brand-rule space-y-2.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                  Captain: Set Rule
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div>
                    <label
                      htmlFor="rule-count"
                      className="block text-xs text-brand-muted mb-1"
                    >
                      Incidents (N)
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
                      className="block text-xs text-brand-muted mb-1"
                    >
                      Period (days)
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
                    className="w-full h-10 px-3 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    Save Rule
                  </button>
                </div>
                <p className="text-[11px] text-brand-muted">
                  Changes are written to the audit trail.
                </p>
              </div>
            )}
          </AnalyticsCard>
        </div>

        {/* 6. Verified Records: Data Quality */}
        <div className="xl:col-span-4">
          <AnalyticsCard
            category="Verified Records"
            title="Data Quality"
            meta={`${quality.total} checked`}
          >
            {/* Clear KPI + Soft-Tint Status Badge */}
            <div className="flex items-center gap-3">
              <p className="tabular-nums text-[34px] leading-none font-semibold text-brand-navy">
                {quality.percent}%
              </p>
              {quality.provisional ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                  Provisional
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Within limit
                </span>
              )}
            </div>

            <p className="text-xs text-brand-muted mt-2.5 leading-relaxed">
              Verified records with a missing or inconsistent category or location (limit:{" "}
              {PROVISIONAL_THRESHOLD_PERCENT}%).
            </p>

            {/* Thin Progress Bar Against 10% Limit */}
            <div className="mt-4 space-y-1.5">
              <div className="h-2 rounded-full bg-slate-100 w-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    quality.provisional ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        quality.percent > 0 ? 4 : 0,
                        Math.round((quality.percent / PROVISIONAL_THRESHOLD_PERCENT) * 100)
                      )
                    )}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-brand-muted tabular-nums">
                <span>0%</span>
                <span>
                  {quality.percent}% of {PROVISIONAL_THRESHOLD_PERCENT}% limit
                </span>
              </div>
            </div>

            {/* Compact Records Needing Review List (Max 3 Rows + View All Link) */}
            {fullView && (
              <div className="mt-5 pt-4 border-t border-brand-rule flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                    Records needing review ({quality.issues.length})
                  </span>
                  {quality.issues.length > 0 && (
                    <Link
                      href="/blotter"
                      className="text-xs font-semibold text-brand-royal hover:text-brand-navy transition-colors no-print"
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
                            className="text-xs font-semibold text-brand-royal hover:text-brand-navy shrink-0 no-print"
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
          </AnalyticsCard>
        </div>
      </section>

      {/* Recent Blotter Entries Table (names: full view only) */}
      {fullView && (
      <section className="swiss-grid-card w-full overflow-hidden">
        <div className="px-5 py-4 bg-white border-b border-brand-rule flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="swiss-label">Latest Encoded Records</span>
            <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
              Recent Blotter Activity
            </h2>
          </div>
          <Link
            href="/blotter"
            className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-brand-royal hover:text-brand-navy transition-colors no-print"
          >
            Open Full Registry ({allEntries.length})
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Desktop Table */}
        <div className="hidden xl:block">
          <table className="w-full table-fixed text-left border-collapse">
            <thead>
              <tr className="bg-brand-navy text-white text-[11px] uppercase tracking-wider">
                <th className="py-3.5 px-3.5 font-bold w-[132px]">Entry No.</th>
                <th className="py-3.5 px-3.5 font-bold w-[120px]">Date Filed</th>
                <th className="py-3.5 px-3.5 font-bold">Complainant</th>
                <th className="py-3.5 px-3.5 font-bold w-[21%]">Respondent</th>
                <th className="py-3.5 px-3.5 font-bold">Nature</th>
                <th className="py-3.5 px-3.5 font-bold w-[164px]">Status</th>
                <th className="py-3.5 px-3.5 font-bold text-right w-[78px] no-print">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-rule/80 text-sm">
              {scopedEntries.slice(0, 8).map((entry, idx) => {
                const isRepeat = repeatRespondents.some((r) =>
                  r.entries.some((re) => re.id === entry.id)
                );
                return (
                  <tr
                    key={entry.id}
                    className={`h-[64px] ${
                      idx % 2 === 1 ? "bg-brand-gray/35" : "bg-white"
                    } hover:bg-brand-royal/[0.06] transition-colors`}
                  >
                    <td className="py-2 px-3.5 align-middle whitespace-nowrap">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-bold text-brand-navy">
                          {entry.entryNo}
                        </span>
                        <span className="text-[11px] text-brand-muted leading-tight">
                          {entry.logbookRef}
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-3.5 align-middle whitespace-nowrap">
                      <span
                        className="text-xs text-slate-700"
                        title={`Filed ${formatReadableDate(entry.dateFiled)}`}
                      >
                        {formatReadableDate(entry.dateFiled)}
                      </span>
                    </td>

                    <td className="py-2 px-3.5 align-middle">
                      <div
                        className="text-sm font-medium text-brand-navy truncate leading-5"
                        title={entry.complainantName}
                      >
                        {entry.complainantName}
                      </div>
                    </td>

                    <td className="py-2 px-3.5 align-middle">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div
                          className={`text-sm font-medium truncate leading-5 ${
                            entry.isUnidentified
                              ? "italic text-brand-muted"
                              : "text-brand-navy"
                          }`}
                          title={
                            entry.isUnidentified
                              ? `${entry.respondentName} — Unidentified suspect`
                              : entry.respondentName
                          }
                        >
                          {entry.respondentName}
                        </div>
                        {entry.isUnidentified ? (
                          <span className="text-[11px] text-brand-muted/85 leading-tight">
                            Unidentified
                          </span>
                        ) : isRepeat ? (
                          <span
                            title="Repeat respondent — appears in multiple blotter records"
                            className="self-start inline-flex items-center px-1.5 py-0.5 rounded-full bg-red-50 text-red-700 text-[10px] font-semibold leading-none whitespace-nowrap"
                          >
                            Repeat respondent
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="py-2 px-3.5 align-middle">
                      <div
                        className="text-sm text-brand-navy truncate leading-5"
                        title={entry.natureOfComplaint}
                      >
                        {entry.natureOfComplaint}
                      </div>
                    </td>

                    <td className="py-2 px-3.5 align-middle whitespace-nowrap">
                      <BlotterStatusCell entry={entry} />
                    </td>

                    <td className="py-2 px-3.5 align-middle text-right whitespace-nowrap no-print">
                      <BlotterViewLink id={entry.id} entryNo={entry.entryNo} />
                    </td>
                  </tr>
                );
              })}

              {scopedEntries.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-brand-muted">
                    No verified blotter records in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Tablet & Mobile Stacked Cards (No Horizontal Scroll) */}
        <div className="xl:hidden">
          <div className="bg-brand-navy text-white px-4 py-2.5 flex items-center justify-between text-[11px] uppercase tracking-wider font-bold">
            <span>Recent Records</span>
            <span className="font-normal text-white/80">
              Latest {Math.min(8, scopedEntries.length)}
            </span>
          </div>

          {scopedEntries.length > 0 ? (
            <div className="p-3 sm:p-4 bg-brand-gray/40 grid grid-cols-1 md:grid-cols-2 gap-3">
              {scopedEntries.slice(0, 8).map((entry) => {
                const isRepeat = repeatRespondents.some((r) =>
                  r.entries.some((re) => re.id === entry.id)
                );
                const statusMeta = getPrimaryStatusMeta(entry);
                const trackMeta = getNonRedundantTrackMeta(entry, statusMeta.label);

                return (
                  <article
                    key={entry.id}
                    className="bg-white border border-brand-rule p-4 flex flex-col justify-between gap-3 hover:border-brand-royal/60 transition-colors min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-brand-navy">{entry.entryNo}</p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {formatReadableDate(entry.dateFiled)} ·{" "}
                          <span className="text-brand-muted">{entry.logbookRef}</span>
                        </p>
                      </div>
                      <BlotterStatusPill entry={entry} />
                    </div>

                    <div className="space-y-2 min-w-0">
                      <p
                        className="text-sm font-semibold text-brand-navy truncate"
                        title={entry.natureOfComplaint}
                      >
                        {entry.natureOfComplaint}
                      </p>

                      <div className="pt-2 border-t border-brand-rule/60">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-brand-muted">
                          Respondent
                        </span>
                        <p
                          className={`text-sm font-medium mt-0.5 truncate ${
                            entry.isUnidentified
                              ? "italic text-brand-muted"
                              : "text-brand-navy"
                          }`}
                          title={entry.respondentName}
                        >
                          {entry.respondentName}
                        </p>
                        {entry.isUnidentified ? (
                          <span className="block text-[11px] text-brand-muted/85 mt-0.5">
                            Unidentified
                          </span>
                        ) : isRepeat ? (
                          <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded-full bg-red-50 text-red-700 text-[10px] font-semibold leading-none">
                            Repeat respondent
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-brand-rule flex items-center justify-between gap-2">
                      {trackMeta ? (
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${trackMeta.textClass}`}
                          title={trackMeta.description}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${trackMeta.dotClass}`}
                            aria-hidden="true"
                          />
                          {trackMeta.label}
                        </span>
                      ) : (
                        <span className="text-xs text-brand-muted">
                          {entry.logbookRef}
                        </span>
                      )}

                      <div className="no-print">
                        <BlotterViewLink id={entry.id} entryNo={entry.entryNo} />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="py-10 px-4 text-center text-sm text-brand-muted">
              No verified blotter records in this period.
            </div>
          )}
        </div>
      </section>
      )}
    </div>

    {/* Print-only: de-identified monthly aggregate report (black on white) */}
    <div className="hidden print-only text-black space-y-5 text-sm" aria-hidden="true">
      <header className="border-b-2 border-black pb-2">
        <p className="text-xs uppercase tracking-widest">
          {BARANGAY_INFO.name} · {BARANGAY_INFO.city}
        </p>
        <h1 className="font-display text-2xl font-bold">Monthly Blotter Summary</h1>
        <p className="text-xs tabular-nums">
          Period: {monthLabel} · Generated {new Date().toLocaleDateString("en-PH")} · Verified
          records only · De-identified aggregate
        </p>
      </header>

      {quality.provisional && (
        <p className="border border-black p-2 text-xs font-bold">
          PROVISIONAL: {quality.percent}% of verified records have a missing or inconsistent
          category or location (limit {PROVISIONAL_THRESHOLD_PERCENT}%).
        </p>
      )}

      <section>
        <h2 className="font-display font-bold text-base border-b border-black mb-1">Totals</h2>
        <table className="w-full text-xs tabular-nums border-collapse">
          <tbody>
            {[
              ["Total verified blotters", stats.total],
              ["Active / open", stats.active],
              ["Pending Lupon", stats.luponPending],
              ["Case status: Endorsed to PNP / PNP track", stats.pnpEndorsed],
              ["External referrals", stats.externalRef],
              ["Settled or closed", stats.settled],
              ["Pending verification (not counted)", pendingVerificationCount],
            ].map(([label, value]) => (
              <tr key={String(label)} className="border-b border-black">
                <td className="py-1">{label}</td>
                <td className="py-1 text-right font-bold">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="font-display font-bold text-base border-b border-black mb-1">
          Incidents by category
        </h2>
        <table className="w-full text-xs tabular-nums border-collapse">
          <tbody>
            {allCategories.map((c) => (
              <tr key={c.name} className="border-b border-black">
                <td className="py-1">{c.name}</td>
                <td className="py-1 text-right font-bold">{c.count}</td>
              </tr>
            ))}
            {allCategories.length === 0 && (
              <tr>
                <td className="py-1">No verified records in this period.</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="font-display font-bold text-base border-b border-black mb-1">
          Top zones (area counts only)
        </h2>
        <table className="w-full text-xs tabular-nums border-collapse">
          <tbody>
            {zoneTop.map((z, idx) => (
              <tr key={z.zone} className="border-b border-black">
                <td className="py-1">
                  {idx + 1}. {z.zone}
                  {flaggedZones.has(z.zone) ? " (Threshold reached)" : ""}
                </td>
                <td className="py-1 text-right font-bold">{z.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="font-display font-bold text-base border-b border-black mb-1">
          Time-of-day pattern
        </h2>
        <table className="w-full text-xs tabular-nums border-collapse">
          <tbody>
            {timeOfDay.map((b) => (
              <tr key={b.label} className="border-b border-black">
                <td className="py-1">{b.label}</td>
                <td className="py-1 text-right font-bold">{b.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="text-xs space-y-1">
        <h2 className="font-display font-bold text-base border-b border-black mb-1">
          Data-quality note
        </h2>
        <p>
          {quality.percent}% of verified records have a missing or inconsistent category or
          location. Figures above 10% are marked provisional.
        </p>
        <p className="font-bold">
          Decision-support only. Based on verified records. Barangay officials decide on actions.
        </p>
      </section>
    </div>
    </>
  );
}
