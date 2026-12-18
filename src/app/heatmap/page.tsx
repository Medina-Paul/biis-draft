"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Layers, Lock, MapPin, Printer, RefreshCw, ShieldCheck } from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { formatClock, useDashboardSnapshot } from "@/components/useDashboardSnapshot";
import { BARANGAY_INFO, COMPLAINT_CATEGORIES, MALAMIG_ZONES } from "@/lib/malamig-zones";
import {
  DENSITY_GRADIENT_CSS,
  getDensityColor,
  type ZoneSummaryRow,
} from "@/lib/heatmap-scale";
import { can } from "@/lib/permissions";
import { isInactiveCaseStatus } from "@/lib/types";

const MalamigLeafletMap = dynamic(
  () => import("@/components/MalamigLeafletMap"),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full min-h-[380px] bg-slate-50 flex items-center justify-center text-xs text-brand-muted">
        Loading Barangay Malamig Map Tiles...
      </div>
    ),
  }
);

type TimeWindow = "ALL" | "MORNING" | "AFTERNOON" | "EVENING" | "LATE_NIGHT";

function classifyTimeWindow(timeStr: string): Exclude<TimeWindow, "ALL"> {
  const hour = Number.parseInt(timeStr.split(":")[0] ?? "12", 10);
  if (hour >= 6 && hour < 12) return "MORNING";
  if (hour >= 12 && hour < 18) return "AFTERNOON";
  if (hour >= 18 && hour < 22) return "EVENING";
  return "LATE_NIGHT";
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });
}

const WINDOW_LABELS: Record<Exclude<TimeWindow, "ALL">, string> = {
  MORNING: "Morning 06–12h",
  AFTERNOON: "Afternoon 12–18h",
  EVENING: "Evening 18–22h",
  LATE_NIGHT: "Late Night 22–06h",
};

const SHORT_TOP_ZONE: Record<string, string> = {
  "Boni Avenue (Light Residences / Condo Corridor)": "Boni Avenue",
  "Dansalan Street": "Dansalan St",
  "Maysilo Circle / San Francisco St": "Maysilo / San Francisco",
  "Pioneer Street / Reliance": "Pioneer / Reliance",
  "Ligaya Street": "Ligaya St",
  "Barangka Drive Border": "Barangka Drive",
  "Cresta Circle / Makiling Street (Barangay Hall)": "Cresta / Makiling",
};

export default function HotspotMapPage() {
  // Only Verified records feed the map, refreshed from the store every 60 seconds.
  const { settings, activeRole } = useBiis();
  const snapshot = useDashboardSnapshot();
  const entries = snapshot.entries;
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [monthFilter, setMonthFilter] = useState("ALL");
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("ALL");
  const [showHeat, setShowHeat] = useState(true);
  const [showMarkers, setShowMarkers] = useState(true);
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);
  const [selectedZone, setSelectedZone] = useState<string | null>(null);

  const months = useMemo(() => {
    const s = new Set<string>();
    entries.forEach((e) => s.add(e.incidentDate.slice(0, 7)));
    return Array.from(s).sort().reverse();
  }, [entries]);

  const filteredEntries = useMemo(() => {
    return entries.filter((e) => {
      if (isInactiveCaseStatus(e.status) || !e.withinJurisdiction) return false;
      if (categoryFilter !== "ALL" && e.natureOfComplaint !== categoryFilter) return false;
      if (monthFilter !== "ALL" && !e.incidentDate.startsWith(monthFilter)) return false;
      if (timeWindow !== "ALL" && classifyTimeWindow(e.incidentTime) !== timeWindow) {
        return false;
      }
      return true;
    });
  }, [entries, categoryFilter, monthFilter, timeWindow]);

  // De-identified points handed to the map: coordinates only.
  const heatPoints = useMemo(
    () =>
      filteredEntries.map((e) => ({
        lat: e.lat,
        lng: e.lng,
        withinJurisdiction: e.withinJurisdiction,
        triageTrack: e.triageTrack,
      })),
    [filteredEntries]
  );

  const zoneSummaries: ZoneSummaryRow[] = useMemo(() => {
    const inZones = MALAMIG_ZONES.filter(
      (z) => z.type !== "outside" && z.lat !== null && z.lng !== null
    );
    return inZones
      .map((zone) => {
        const rows = filteredEntries.filter((e) => e.locationZone === zone.name);
        const natureMap = new Map<string, number>();
        const windowMap = new Map<Exclude<TimeWindow, "ALL">, number>();

        for (const r of rows) {
          natureMap.set(r.natureOfComplaint, (natureMap.get(r.natureOfComplaint) ?? 0) + 1);
          const win = classifyTimeWindow(r.incidentTime);
          windowMap.set(win, (windowMap.get(win) ?? 0) + 1);
        }

        const topNature =
          Array.from(natureMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";
        const topWinKey =
          Array.from(windowMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];

        return {
          zoneName: zone.name,
          count: rows.length,
          topNature,
          peakWindow: topWinKey ? WINDOW_LABELS[topWinKey] : "—",
          lat: zone.lat!,
          lng: zone.lng!,
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [filteredEntries]);

  const maxZoneCount = useMemo(
    () => Math.max(...zoneSummaries.map((z) => z.count), 1),
    [zoneSummaries]
  );
  const activeZonesCount = useMemo(
    () => zoneSummaries.filter((z) => z.count > 0).length,
    [zoneSummaries]
  );
  const topZone = zoneSummaries[0]?.count ? zoneSummaries[0] : null;

  // Respect Barangay Captain Feature Toggle
  if (!settings.heatmapEnabled) {
    return (
      <div className="bg-white border border-brand-rule rounded-lg p-10 max-w-2xl mx-auto text-center space-y-4">
        <Lock className="w-8 h-8 text-brand-navy mx-auto" />
        <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
          Pending Barangay Captain Approval
        </span>
        <h1 className="font-display text-xl font-bold text-brand-navy">
          Blotter Hotspot Map is Currently Disabled
        </h1>
        <p className="text-sm text-brand-muted leading-relaxed">
          Per Barangay Malamig governance controls, the Incident Hotspot Map can be toggled on or
          off by the Barangay Captain / System Administrator.
        </p>
        {can(activeRole, "admin") && (
          <Link
            href="/admin"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            Open Admin Controls
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      {/* Header & Filter Bar */}
      <section className="bg-white border border-brand-rule rounded-lg p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-brand-rule">
          <h1 className="font-display text-xl font-bold text-brand-navy flex flex-wrap items-baseline gap-2 min-w-0">
            <span>Hotspot Map</span>
            <span className="text-sm font-normal text-brand-muted tabular-nums">
              ({filteredEntries.length} incidents)
            </span>
          </h1>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-xs text-brand-muted tabular-nums mr-1" role="status">
              Refreshed:{" "}
              <span className="font-semibold text-brand-navy">
                {formatClock(snapshot.refreshedAt)}
              </span>
            </span>
            <button
              type="button"
              onClick={snapshot.refresh}
              className="h-9 px-3 rounded-md text-xs font-semibold border bg-white text-brand-navy border-brand-rule hover:bg-brand-gray inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-brand-muted" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowHeat((v) => !v)}
              className={`h-9 px-3 rounded-md text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                showHeat
                  ? "bg-brand-navy text-white border-brand-navy"
                  : "bg-white text-brand-muted border-brand-rule hover:text-brand-navy"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Heatmap Layer
            </button>
            <button
              type="button"
              onClick={() => setShowMarkers((v) => !v)}
              className={`h-9 px-3 rounded-md text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                showMarkers
                  ? "bg-brand-royal text-white border-brand-royal"
                  : "bg-white text-brand-muted border-brand-rule hover:text-brand-navy"
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              Zone Counts
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print h-9 px-3 rounded-md text-xs font-semibold border bg-brand-navy hover:bg-brand-royal text-white border-brand-navy inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Patrol Summary
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="heatmap-category"
              className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
            >
              Nature of Complaint
            </label>
            <select
              id="heatmap-category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setSelectedZone(null);
              }}
              className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-xs font-medium text-brand-navy"
            >
              <option value="ALL">All Incident Categories</option>
              {COMPLAINT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="heatmap-month"
              className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
            >
              Month
            </label>
            <select
              id="heatmap-month"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setSelectedZone(null);
              }}
              className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-xs tabular-nums font-medium text-brand-navy"
            >
              <option value="ALL">All Months</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="heatmap-window"
              className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted mb-1.5"
            >
              Time-of-Day Window
            </label>
            <select
              id="heatmap-window"
              value={timeWindow}
              onChange={(e) => {
                setTimeWindow(e.target.value as TimeWindow);
                setSelectedZone(null);
              }}
              className="w-full h-10 px-3 rounded-md bg-white border border-brand-rule focus:border-brand-royal focus:outline-none text-xs font-medium text-brand-navy"
            >
              <option value="ALL">All Hours (24h)</option>
              <option value="MORNING">Morning (06:00 – 11:59)</option>
              <option value="AFTERNOON">Afternoon (12:00 – 17:59)</option>
              <option value="EVENING">Evening (18:00 – 21:59)</option>
              <option value="LATE_NIGHT">Late Night (22:00 – 05:59)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Main Two-Column Layout (~65% Map / ~35% Area Count Summary, Equal Desktop Height 680px) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Map Card (8/12 cols) */}
        <div className="lg:col-span-8 bg-white border border-brand-rule rounded-lg overflow-hidden flex flex-col lg:h-[680px] min-w-0">
          {/* Interactive Map Canvas Filling Card */}
          <div className="w-full h-[380px] sm:h-[420px] lg:h-auto lg:flex-1 min-h-0 relative">
            <MalamigLeafletMap
              entries={heatPoints}
              zoneSummaries={zoneSummaries}
              showHeat={showHeat}
              showMarkers={showMarkers}
              hoveredZone={hoveredZone}
              selectedZone={selectedZone}
              onHoverZone={setHoveredZone}
              onSelectZone={(zoneName) =>
                setSelectedZone((prev) => (prev === zoneName ? null : zoneName))
              }
            />
          </div>

          {/* Slim Map Footer Bar (Coordinates + Collapsed Legend on Tablet/Mobile) */}
          <footer className="px-4 sm:px-5 py-3 border-t border-brand-rule bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-brand-muted shrink-0">
            <span className="tabular-nums">
              Center: {BARANGAY_INFO.hallCoords.lat.toFixed(4)}° N,{" "}
              {BARANGAY_INFO.hallCoords.lng.toFixed(4)}° E (Brgy. Malamig Hall)
            </span>

            {/* Collapsed Legend Row for Tablet & Mobile (Desktop uses map overlay) */}
            <div className="lg:hidden flex items-center gap-2.5">
              <span className="text-[11px] font-semibold text-brand-navy whitespace-nowrap">
                Incident density
              </span>
              <span className="text-[11px] text-brand-muted">Low</span>
              <div
                className="h-2 w-24 rounded-full shrink-0"
                style={{ background: DENSITY_GRADIENT_CSS }}
              />
              <span className="text-[11px] text-brand-muted">High</span>
            </div>
          </footer>
        </div>

        {/* Right: Area Count Summary Card (4/12 cols, Matching 680px Desktop Height) */}
        <aside className="lg:col-span-4 bg-white border border-brand-rule rounded-lg p-6 flex flex-col lg:h-[680px] min-w-0">
          {/* Shared Card Header */}
          <header className="pb-4 border-b border-brand-rule shrink-0">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted leading-none">
              Area Count Summary
            </span>
            <h2 className="font-display text-[18px] leading-snug font-semibold text-brand-navy mt-1.5">
              Blotter Volume by Zone
            </h2>
            <p className="text-xs text-brand-muted mt-1 leading-relaxed">
              Descriptive incident counts to support manual Bantay Bayan visibility planning.
            </p>
          </header>

          {/* Compact Summary Strip */}
          <div className="grid grid-cols-3 gap-2 py-3 border-b border-brand-rule shrink-0">
            <div className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
                Incidents
              </span>
              <span className="block text-sm font-bold text-brand-navy tabular-nums mt-0.5">
                {filteredEntries.length}
              </span>
            </div>
            <div className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
                Active Zones
              </span>
              <span className="block text-sm font-bold text-brand-navy tabular-nums mt-0.5">
                {activeZonesCount} of {zoneSummaries.length}
              </span>
            </div>
            <div className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
                Top Zone
              </span>
              <span
                className="block text-xs font-semibold text-brand-navy truncate mt-0.5"
                title={topZone?.zoneName ?? "None"}
              >
                {topZone ? SHORT_TOP_ZONE[topZone.zoneName] ?? topZone.zoneName : "—"}
              </span>
            </div>
          </div>

          {/* Zone List (Scrolls Inside Card on Desktop; Normal Flow on Tablet/Mobile) */}
          <div className="flex-1 lg:overflow-y-auto divide-y divide-brand-rule/80 -mx-2 px-2 mt-1">
            {zoneSummaries.map((z, idx) => {
              const rank = idx + 1;
              const color = getDensityColor(z.count, maxZoneCount);
              const sharePct =
                z.count > 0 ? Math.max(4, Math.round((z.count / maxZoneCount) * 100)) : 0;
              const isSelected = selectedZone === z.zoneName;
              const isHovered = hoveredZone === z.zoneName;

              return (
                <button
                  key={z.zoneName}
                  type="button"
                  onMouseEnter={() => setHoveredZone(z.zoneName)}
                  onMouseLeave={() => setHoveredZone(null)}
                  onClick={() =>
                    setSelectedZone((prev) => (prev === z.zoneName ? null : z.zoneName))
                  }
                  aria-pressed={isSelected}
                  className={`w-full text-left min-h-[66px] py-2.5 px-2.5 flex flex-col justify-center gap-1.5 border-l-2 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-blue-50/70 border-l-brand-navy"
                      : isHovered
                      ? "bg-slate-50 border-l-brand-royal/50"
                      : "bg-white hover:bg-slate-50 border-l-transparent"
                  }`}
                >
                  <div className="flex items-center gap-3 w-full min-w-0">
                    {/* Rank Circle Matching Map Marker Color */}
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold tabular-nums shrink-0"
                      style={{
                        backgroundColor: color,
                        color: z.count > 0 ? "#FFFFFF" : "#475569",
                      }}
                    >
                      {rank}
                    </span>

                    {/* Zone Name + Count on Top Row, Top Complaint + Peak Time Below (no harsh truncation) */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-sm font-semibold leading-snug break-words min-w-0 ${
                            z.count > 0 ? "text-brand-navy" : "text-brand-muted"
                          }`}
                          title={z.zoneName}
                        >
                          {SHORT_TOP_ZONE[z.zoneName] ?? z.zoneName}
                        </p>
                        <span
                          className={`text-sm font-bold tabular-nums leading-snug shrink-0 ${
                            z.count > 0 ? "text-brand-navy" : "text-brand-muted"
                          }`}
                        >
                          {z.count}
                        </span>
                      </div>

                      {z.count > 0 ? (
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span
                            className="text-xs text-brand-muted leading-tight break-words"
                            title={`Top complaint: ${z.topNature}`}
                          >
                            Top: {z.topNature}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium whitespace-nowrap leading-none shrink-0">
                            {z.peakWindow}
                          </span>
                        </div>
                      ) : (
                        <p className="text-xs text-brand-muted/80 italic leading-tight">
                          No incidents recorded
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Thin Share Bar Using Identical Map Color Scale */}
                  <div className="pl-9 w-full">
                    <div className="h-1 rounded-full bg-slate-100 w-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${sharePct}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Slim Light-Gray Privacy Info Bar */}
          <div className="mt-4 pt-3 border-t border-brand-rule shrink-0">
            <div className="px-3 py-2.5 rounded-md bg-slate-50 border border-brand-rule/80 flex items-start gap-2 text-xs text-brand-muted leading-relaxed">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-brand-muted" aria-hidden="true" />
              <span>
                Individual names, house/unit numbers, and statements are excluded from this map
                view.
              </span>
            </div>
          </div>
        </aside>
      </section>

      {/* Print-Only Bantay Bayan Patrol Briefing Sheet */}
      <section className="hidden print-only space-y-4 pt-4 border-t border-black">
        <div>
          <p className="text-xs uppercase font-bold">
            {BARANGAY_INFO.name} · {BARANGAY_INFO.city}
          </p>
          <h2 className="text-lg font-bold">Bantay Bayan Patrol Priority Briefing</h2>
          <p className="text-xs">
            Filter: {categoryFilter === "ALL" ? "All Categories" : categoryFilter} ·{" "}
            {monthFilter === "ALL" ? "All Months" : formatMonthLabel(monthFilter)} ·{" "}
            {timeWindow === "ALL" ? "All Hours (24h)" : WINDOW_LABELS[timeWindow]} (
            {filteredEntries.length} total incidents)
          </p>
        </div>

        <table className="w-full text-xs border-collapse border border-black">
          <thead>
            <tr className="border-b border-black bg-slate-100">
              <th className="text-left p-2 border-r border-black">Rank</th>
              <th className="text-left p-2 border-r border-black">Zone / Area</th>
              <th className="text-right p-2 border-r border-black">Incidents</th>
              <th className="text-left p-2 border-r border-black">Top Complaint</th>
              <th className="text-left p-2">Peak Patrol Window</th>
            </tr>
          </thead>
          <tbody>
            {zoneSummaries
              .filter((z) => z.count > 0)
              .map((z, i) => (
                <tr key={z.zoneName} className="border-b border-black">
                  <td className="p-2 border-r border-black font-bold">#{i + 1}</td>
                  <td className="p-2 border-r border-black font-semibold">{z.zoneName}</td>
                  <td className="p-2 border-r border-black text-right font-bold">{z.count}</td>
                  <td className="p-2 border-r border-black">{z.topNature}</td>
                  <td className="p-2">{z.peakWindow}</td>
                </tr>
              ))}
          </tbody>
        </table>

        <p className="text-[11px]">
          Privacy notice: Counts are area-level only. No personal names, house numbers, or complaint
          statements are included.
        </p>
      </section>
    </div>
  );
}
