"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Layers, Lock, MapPin, ShieldCheck } from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { formatClock, useDashboardSnapshot } from "@/components/useDashboardSnapshot";
import { BARANGAY_INFO, COMPLAINT_CATEGORIES, MALAMIG_ZONES } from "@/lib/malamig-zones";
import type { ZoneSummaryRow } from "@/components/MalamigLeafletMap";
import { can } from "@/lib/permissions";

const MalamigLeafletMap = dynamic(
  () => import("@/components/MalamigLeafletMap"),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-[500px] bg-brand-gray border border-brand-rule flex items-center justify-center tabular-nums text-xs text-brand-muted">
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

const WINDOW_LABELS: Record<Exclude<TimeWindow, "ALL">, string> = {
  MORNING: "Morning (06–12h)",
  AFTERNOON: "Afternoon (12–18h)",
  EVENING: "Evening (18–22h)",
  LATE_NIGHT: "Late Night (22–06h)",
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

  const months = useMemo(() => {
    const s = new Set<string>();
    entries.forEach((e) => s.add(e.incidentDate.slice(0, 7)));
    return Array.from(s).sort().reverse();
  }, [entries]);

  const filteredEntries = useMemo(() => {
    return entries.filter((e) => {
      if (e.status === "Voided" || !e.withinJurisdiction) return false;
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
    const inZones = MALAMIG_ZONES.filter((z) => z.type !== "outside" && z.lat !== null && z.lng !== null);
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

  // Respect Barangay Captain Feature Toggle
  if (!settings.heatmapEnabled) {
    return (
      <div className="swiss-grid-card p-10 max-w-2xl mx-auto text-center space-y-4 border-t-4 border-t-brand-royal">
        <Lock className="w-8 h-8 text-brand-navy mx-auto" />
        <span className="swiss-label block">Pending Barangay Captain Approval</span>
        <h1 className="font-display text-xl font-bold text-brand-navy">
          Blotter Hotspot Map is Currently Disabled
        </h1>
        <p className="text-sm text-brand-muted leading-relaxed">
          Per Barangay Malamig governance controls, the Incident Hotspot Map can be toggled on or off by the Barangay Captain / System Administrator.
        </p>
        {can(activeRole, "admin") && (
          <Link
            href="/admin"
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-navy text-white text-xs font-bold uppercase tracking-wider"
          >
            <ShieldCheck className="w-4 h-4" />
            Open Admin Controls
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Filter Strip */}
      <section className="swiss-grid-card p-5 border-t-4 border-t-brand-royal space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-brand-rule">
          <div>
            <span className="swiss-label text-brand-royal">
              Anonymized Area Counts · Zero Personal Names Displayed
            </span>
            <h1 className="font-display text-xl font-bold text-brand-navy mt-0.5">
              {BARANGAY_INFO.name} Blotter Hotspot Map ({filteredEntries.length} in-jurisdiction blotters)
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-[11px] text-brand-muted tabular-nums" role="status">
              Last refreshed:{" "}
              <span className="font-bold text-brand-navy">{formatClock(snapshot.refreshedAt)}</span>{" "}
              (auto every 60 s)
            </span>
            <button
              type="button"
              onClick={snapshot.refresh}
              className="h-9 px-3 text-xs font-bold uppercase tracking-wider border bg-white text-brand-navy border-brand-navy hover:bg-brand-gray inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowHeat((v) => !v)}
              className={`h-9 px-3 text-xs font-bold uppercase tracking-wider border inline-flex items-center gap-1.5 whitespace-nowrap ${
                showHeat
                  ? "bg-brand-navy text-white border-brand-navy"
                  : "bg-white text-brand-muted border-brand-rule"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Heatmap Layer
            </button>
            <button
              type="button"
              onClick={() => setShowMarkers((v) => !v)}
              className={`h-9 px-3 text-xs font-bold uppercase tracking-wider border inline-flex items-center gap-1.5 whitespace-nowrap ${
                showMarkers
                  ? "bg-brand-royal text-white border-brand-royal"
                  : "bg-white text-brand-muted border-brand-rule"
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              Zone Counts
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="swiss-label block mb-1">Nature of Complaint</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs font-medium"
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
            <label className="swiss-label block mb-1">Month</label>
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs tabular-nums font-medium"
            >
              <option value="ALL">All Months</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="swiss-label block mb-1">Time-of-Day Window</label>
            <select
              value={timeWindow}
              onChange={(e) => setTimeWindow(e.target.value as TimeWindow)}
              className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs font-medium"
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

      {/* Map + Zone Density Table */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 swiss-grid-card p-4 space-y-3">
          <MalamigLeafletMap
            entries={heatPoints}
            zoneSummaries={zoneSummaries}
            showHeat={showHeat}
            showMarkers={showMarkers}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-brand-muted pt-1">
            <span>
              Center: {BARANGAY_INFO.hallCoords.lat.toFixed(4)}° N,{" "}
              {BARANGAY_INFO.hallCoords.lng.toFixed(4)}° E (Brgy. Malamig Hall)
            </span>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 bg-brand-gold inline-block" /> Low
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 bg-brand-royal inline-block" /> Moderate
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 bg-[#D97706] inline-block" /> Elevated
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 bg-[#C24470] inline-block" /> High Density
              </span>
            </div>
          </div>
        </div>

        {/* Right Side: Area Density Breakdown */}
        <div className="xl:col-span-4 swiss-grid-card p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-brand-rule">
              <span className="swiss-label text-brand-navy">Area Count Summary</span>
              <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                Blotter Volume by Zone
              </h2>
              <p className="text-[11px] text-brand-muted mt-1">
                Descriptive incident counts only to support manual Bantay Bayan visibility planning.
              </p>
            </div>

            <div className="mt-4 divide-y divide-brand-rule">
              {zoneSummaries.map((z, idx) => (
                <div key={z.zoneName} className="py-3 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold text-brand-navy leading-snug">
                      <span className="tabular-nums text-brand-muted mr-1.5">
                        0{idx + 1}
                      </span>
                      {z.zoneName}
                    </span>
                    <span
                      className={`tabular-nums text-xs font-bold px-2 py-0.5 border tabular-nums shrink-0 ${
                        z.count >= 8
                          ? "bg-[#FCECF2] text-[#9B1C48] border-[#C24470]"
                          : z.count > 0
                          ? "bg-brand-gray text-brand-navy border-brand-royal"
                          : "bg-brand-gray text-brand-muted border-brand-rule"
                      }`}
                    >
                      {z.count}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-brand-muted pl-5">
                    <span>Top: {z.topNature}</span>
                    <span className="tabular-nums text-[10px]">{z.peakWindow}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 p-3 bg-brand-gray border border-brand-rule text-[11px] text-brand-muted leading-relaxed">
            <strong className="text-brand-navy">Privacy Notice:</strong> Individual names, house/unit numbers, and statements are strictly excluded from this map view.
          </div>
        </div>
      </section>
    </div>
  );
}
