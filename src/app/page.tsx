"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Download,
  MapPin,
  Printer,
  RefreshCw,
} from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { formatClock, useDashboardSnapshot } from "@/components/useDashboardSnapshot";
import { useAuditOnPrint } from "@/components/useAuditOnPrint";
import {
  AnalyticsCard,
  VerticalBarChart,
  type VerticalBarItem,
} from "@/components/OverviewAnalyticsCard";
import { BARANGAY_INFO } from "@/lib/malamig-zones";
import { can, isLuponReferral } from "@/lib/permissions";
import { isInactiveCaseStatus } from "@/lib/types";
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

// Same six 4-hour buckets as computeTimeOfDay, written in 12-hour time.
const TIME_BUCKET_12H = [
  { start: "12 AM", end: "4 AM" },
  { start: "4 AM", end: "8 AM" },
  { start: "8 AM", end: "12 PM" },
  { start: "12 PM", end: "4 PM" },
  { start: "4 PM", end: "8 PM" },
  { start: "8 PM", end: "12 AM" },
] as const;

function timeBucketReadable(index: number): string {
  const b = TIME_BUCKET_12H[index];
  return `${b.start} – ${b.end}`;
}

export default function DashboardPage() {
  const { settings, activeRole } = useBiis();
  // Verified records only, recomputed from the store every 60 seconds (or on demand).
  const snapshot = useDashboardSnapshot();
  const entries = snapshot.entries;
  const pendingVerificationCount = snapshot.pending;
  const fullView = can(activeRole, "overview_full");
  const canExport = can(activeRole, "export");
  const canOpenMap = can(activeRole, "heatmap");
  const [selectedMonth, setSelectedMonth] = useState<string>("ALL");

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => set.add(getMonthKey(e.dateFiled)));
    return Array.from(set).sort().reverse();
  }, [entries]);

  const scopedEntries = useMemo(() => {
    const activeSet = entries.filter((e) => !isInactiveCaseStatus(e.status));
    if (selectedMonth === "ALL") return activeSet;
    return activeSet.filter((e) => getMonthKey(e.dateFiled) === selectedMonth);
  }, [entries, selectedMonth]);

  const stats = useMemo(() => {
    const isPoliceRef = (e: (typeof scopedEntries)[number]) => {
      const ref = (e.referredTo ?? "").toLowerCase();
      return (
        ref === "police" ||
        ref.includes("pnp") ||
        e.triageTrack === "Police" ||
        e.triageTrack === "PNP Endorsement"
      );
    };
    const total = scopedEntries.length;
    const active = scopedEntries.filter((e) => e.status === "Pending").length;
    const luponPending = scopedEntries.filter(
      (e) => e.status === "Referred" && isLuponReferral(e.referredTo, e.triageTrack)
    ).length;
    const pnpEndorsed = scopedEntries.filter(
      (e) => e.status === "Referred" && isPoliceRef(e)
    ).length;
    const externalRef = scopedEntries.filter(
      (e) =>
        e.status === "Referred" &&
        !isLuponReferral(e.referredTo, e.triageTrack) &&
        !isPoliceRef(e)
    ).length;
    const settled = scopedEntries.filter((e) => e.status === "Resolved").length;

    return { total, active, luponPending, pnpEndorsed, externalRef, settled };
  }, [scopedEntries]);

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
    for (const e of entries.filter((item) => !isInactiveCaseStatus(item.status))) {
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
      timeOfDay.map((bucket, i) => ({
        id: bucket.label,
        // Two short lines so the six labels fit on narrow screens: "8 PM" / "to 12 AM".
        label: TIME_BUCKET_12H[i].start,
        subLabel: `to ${TIME_BUCKET_12H[i].end}`,
        value: bucket.count,
        tooltip: `${timeBucketReadable(i)} — ${bucket.count} ${
          bucket.count === 1 ? "incident" : "incidents"
        }`,
        highlighted: peakTimeBucket.index === i && bucket.count > 0,
      })),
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

  const kpis = [
    {
      code: "01",
      label: "Total Blotters",
      value: stats.total,
      sub: selectedMonth === "ALL" ? "Verified records" : formatMonthLabel(selectedMonth),
      accent: "border-t-brand-royal",
      href: "/blotter",
    },
    {
      code: "02",
      label: "Pending",
      value: stats.active,
      sub: "Awaiting referral or resolution",
      accent: "border-t-brand-navy",
      href: "/blotter?status=Pending",
    },
    {
      code: "03",
      label: "Referred to Lupon",
      value: stats.luponPending,
      sub: "Mediation hearings",
      accent: "border-t-[#D97706]",
      href: "/blotter?status=Referred&track=Lupon",
    },
    {
      code: "04",
      label: "Referred to Police",
      value: stats.pnpEndorsed,
      sub: "Severe / Unknown person",
      accent: "border-t-[#C24470]",
      href: "/blotter?status=Referred&track=Police",
    },
    {
      code: "05",
      label: "External Referrals",
      value: stats.externalRef,
      sub: "Other offices / barangays",
      accent: "border-t-brand-muted",
      href: "/blotter?status=Referred&track=External%20Referral",
    },
  ];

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
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight print:text-black">
              Blotter Overview
            </h1>
            <p className="text-xs text-white/80 mt-1 print:text-black">
              {BARANGAY_INFO.name} · {BARANGAY_INFO.city}
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 no-print">
            <select
              aria-label="Filter summary by month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-9 px-3 py-1 bg-white border border-white text-xs leading-normal tabular-nums font-semibold text-brand-navy whitespace-nowrap"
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

      {/* Compact status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-brand-muted">
        <div className="flex flex-wrap items-center gap-3">
          {pendingVerificationCount > 0 && (
            <Link
              href="/blotter?status=Pending%20Verification"
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 font-semibold text-amber-900 tabular-nums transition-colors"
            >
              <span>{pendingVerificationCount} pending verification</span>
              <ArrowRight className="w-3 h-3" aria-hidden="true" />
            </Link>
          )}
          {!fullView && <span>Counts-only view</span>}
          {quality.provisional && (
            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
              Provisional ({quality.percent}% need review)
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          <span className="tabular-nums" role="status">
            Updated {formatClock(snapshot.refreshedAt)}
          </span>
          <button
            type="button"
            onClick={snapshot.refresh}
            className="shrink-0 px-2.5 py-1 rounded inline-flex items-center gap-1.5 bg-white hover:bg-brand-gray border border-brand-rule text-brand-navy text-[11px] font-semibold"
          >
            <RefreshCw className="w-3 h-3" />
            Refresh
          </button>
        </div>
      </div>

      {/* 1. Summary cards (hairline divided) */}
      <section className="grid grid-cols-2 lg:grid-cols-5 border-t border-l border-brand-rule bg-white">
        {kpis.map((kpi, idx) => {
          const inner = (
            <>
              <div className="min-h-[2rem] flex items-start">
                <span className="swiss-label leading-tight">{kpi.label}</span>
              </div>
              <p className="tabular-nums text-3xl font-bold text-brand-navy mt-1.5">
                {String(kpi.value).padStart(2, "0")}
              </p>
              <p className="text-[11px] text-brand-muted mt-1.5 leading-tight">
                {kpi.sub}
              </p>
            </>
          );

          // Five cards in a two-column mobile grid: let the last one span the full row.
          const spanClass = idx === kpis.length - 1 ? "col-span-2 lg:col-span-1" : "";

          return (
            <Link
              key={kpi.code}
              href={kpi.href}
              className={`p-4 xl:p-5 border-r border-b border-brand-rule border-t-4 ${kpi.accent} ${spanClass} flex flex-col justify-between hover:bg-brand-gray/40 transition-colors`}
            >
              {inner}
            </Link>
          );
        })}
      </section>

      {/* 2. Cases per Month + Areas with Most Cases (side by side, one column on small screens) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        <AnalyticsCard title="Cases per Month" meta={monthlyMetaLabel}>
          <VerticalBarChart
            items={monthlyBarItems}
            ariaLabel={`Cases per month: ${monthlyTrend
              .map((m) => `${m.label} ${m.count}`)
              .join(", ")}`}
            onSelect={(monthId) =>
              setSelectedMonth((prev) => (prev === monthId ? "ALL" : monthId))
            }
            emptyMessage="No monthly records available."
          />
        </AnalyticsCard>

        <AnalyticsCard title="Areas with Most Cases" meta={monthLabel}>
          <div className="flex items-center justify-end gap-2 mb-2 min-h-[1.25rem]">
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
            <p className="text-xs text-brand-muted py-3">No incidents inside Barangay Malamig.</p>
          ) : (
            <ol className="divide-y divide-brand-rule/70">
              {zoneTop.map((z, idx) => {
                const isFlagged = flaggedZones.has(z.zone);
                return (
                  <li
                    key={z.zone}
                    className="h-10 flex items-center justify-between gap-2.5 text-xs"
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
        </AnalyticsCard>
      </section>

      {/* 3. Incidents by Complaint + When Incidents Happen (side by side, one column on small screens) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        <AnalyticsCard title="Incidents by Complaint" meta={`${stats.total} total`}>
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

        <AnalyticsCard title="When Incidents Happen" meta={monthLabel}>
          <VerticalBarChart
            items={timeOfDayBarItems}
            ariaLabel={`When incidents happen: ${timeOfDay
              .map((b, i) => `${timeBucketReadable(i)} ${b.count}`)
              .join(", ")}`}
            emptyMessage="No time-of-day data available."
          />

          <div className="mt-auto pt-4 border-t border-brand-rule flex items-center justify-between gap-2 text-xs">
            {peakTimeBucket.index >= 0 ? (
              <>
                <span className="text-brand-muted">
                  Peak:{" "}
                  <strong className="font-semibold text-brand-navy">
                    {timeBucketReadable(peakTimeBucket.index)}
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
      </section>

      {/* 4. High-activity areas (the rule itself is edited on the Admin page) */}
      <section>
        <AnalyticsCard
          title="High-Activity Areas"
          subtitle={`${settings.threshold.count}+ incidents in one zone within ${settings.threshold.days} days`}
          meta={`${thresholdFlags.length} active`}
        >
          {thresholdFlags.length === 0 ? (
            <p className="text-sm text-brand-muted py-4">
              No zone has reached the current threshold.
            </p>
          ) : (
            <ul className="max-h-[240px] overflow-y-auto divide-y divide-brand-rule/80 -mx-1 px-1">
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
        </AnalyticsCard>
      </section>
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
              ["Pending", stats.active],
              ["Referred to Lupon", stats.luponPending],
              ["Referred to Police", stats.pnpEndorsed],
              ["External referrals", stats.externalRef],
              ["Resolved", stats.settled],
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
