"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  HelpCircle,
  Lock,
  ScanLine,
  Search,
  X,
} from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { STREET_OUTSIDE } from "@/lib/address";
import { computeRepeatRespondents, nameSimilarity } from "@/lib/fuzzy-match";
import { MALAMIG_ZONES } from "@/lib/malamig-zones";
import { can, canViewCase } from "@/lib/permissions";
import { maskEntryAddress } from "@/lib/privacy";
import type { AddressParts, BlotterEntry, CaseStatus, TriageTrack } from "@/lib/types";

const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;

const SHORT_ZONE_LABELS: Record<string, string> = {
  "Boni Avenue (Light Residences / Condo Corridor)": "Boni Ave · Light Residences",
  "Dansalan Street": "Dansalan St",
  "Maysilo Circle / San Francisco St": "Maysilo Circle / San Francisco",
  "Pioneer Street / Reliance": "Pioneer St / Reliance",
  "Ligaya Street": "Ligaya St",
  "Barangka Drive Border": "Barangka Drive",
  "Cresta Circle / Makiling Street (Barangay Hall)": "Cresta Circle / Makiling St",
  "Outside Barangay Malamig": "Outside Brgy. Malamig",
};

function shortenZone(zone: string): string {
  return SHORT_ZONE_LABELS[zone] ?? zone;
}

/**
 * Formats an ISO YYYY-MM-DD date string as "Dec 5, 2026" without UTC timezone shifts.
 */
function formatReadableDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate?.trim() ?? "");
  if (!match) return isoDate || "—";
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Formats 24-hour "HH:MM" as readable "10:30 PM".
 */
function formatReadableTime(time24: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(time24?.trim() ?? "");
  if (!match) return time24 || "—";
  const hour24 = Number(match[1]);
  const minute = match[2];
  if (Number.isNaN(hour24) || hour24 > 23) return time24;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${minute} ${suffix}`;
}

/**
 * Returns true if the incident date is more than 1 year (365 days) before the filing date.
 */
function isIncidentMoreThanOneYearOld(incidentDate: string, dateFiled: string): boolean {
  const incMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(incidentDate?.trim() ?? "");
  const fileMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateFiled?.trim() ?? "");
  if (!incMatch || !fileMatch) return false;
  const incMs = Date.UTC(Number(incMatch[1]), Number(incMatch[2]) - 1, Number(incMatch[3]));
  const fileMs = Date.UTC(Number(fileMatch[1]), Number(fileMatch[2]) - 1, Number(fileMatch[3]));
  const diffDays = (fileMs - incMs) / (1000 * 60 * 60 * 24);
  return diffDays > 365;
}

interface FormattedAddress {
  /** Short street/area text to display, or null when only masked placeholder remains. */
  shortText: string | null;
  /** True when the displayed address is masked (shows subtle lock + "Masked" if no street remains). */
  isMaskedOnly: boolean;
  /** Full masked address text for hover tooltip (never reveals unmasked data). */
  tooltip: string;
}

const REDUNDANT_BRGY_RE = /^(brgy\.?|barangay)\s+malamig$/i;
const REDUNDANT_CITY_RE = /^(city\s+of\s+)?mandaluyong(\s+city)?$/i;
const MASKED_TOKEN_RE = /^\[masked(?:\s+address)?\]$/i;

/**
 * Produces a concise street/area label derived strictly from the already-masked address.
 * Never reveals unmasked house/unit numbers.
 */
function formatDisplayAddress(
  parts: AddressParts | undefined,
  rawAddress: string | null | undefined,
  fallbackText = "No address"
): FormattedAddress {
  const fullMasked = maskEntryAddress(parts, rawAddress);

  if ((!parts && (!rawAddress || !rawAddress.trim())) || fullMasked === "—") {
    return { shortText: fallbackText, isMaskedOnly: false, tooltip: fallbackText };
  }

  if (parts) {
    if (parts.street === STREET_OUTSIDE) {
      const outside = [parts.barangay, parts.city].filter(Boolean).join(", ");
      return {
        shortText: outside || "Outside Brgy. Malamig",
        isMaskedOnly: false,
        tooltip: fullMasked,
      };
    }

    const rawStreet = parts.street.trim();
    if (rawStreet) {
      const cleanedSegments = rawStreet
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s && !REDUNDANT_BRGY_RE.test(s) && !REDUNDANT_CITY_RE.test(s));
      const joined = cleanedSegments.join(", ");
      const compact = shortenZone(joined || rawStreet);
      return {
        shortText: compact,
        isMaskedOnly: false,
        tooltip: fullMasked,
      };
    }

    return {
      shortText: null,
      isMaskedOnly: true,
      tooltip: `Address masked for privacy: ${fullMasked}`,
    };
  }

  // Legacy records (only have raw full address; maskEntryAddress already masked segment 0)
  const segments = fullMasked
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  let sawMasked = false;
  const kept: string[] = [];
  for (const seg of segments) {
    if (MASKED_TOKEN_RE.test(seg)) {
      sawMasked = true;
      continue;
    }
    if (REDUNDANT_BRGY_RE.test(seg)) continue;
    if (REDUNDANT_CITY_RE.test(seg)) continue;
    kept.push(seg);
  }

  if (kept.length > 0) {
    return {
      shortText: kept.join(", "),
      isMaskedOnly: false,
      tooltip: fullMasked,
    };
  }

  if (sawMasked) {
    return {
      shortText: null,
      isMaskedOnly: true,
      tooltip: `Address masked for privacy: ${fullMasked}`,
    };
  }

  return {
    shortText: fullMasked,
    isMaskedOnly: false,
    tooltip: fullMasked,
  };
}

interface PrimaryStatusMeta {
  label: string;
  pillClass: string;
  dotClass: string;
  description: string;
}

function getPrimaryStatusMeta(entry: BlotterEntry): PrimaryStatusMeta {
  if (entry.verificationStatus === "Pending Verification") {
    return {
      label: "Pending Verification",
      pillClass: "bg-amber-50 text-amber-800",
      dotClass: "bg-amber-500",
      description: `Case status is ${entry.status}; awaiting staff verification against the physical blotter form.`,
    };
  }

  switch (entry.status) {
    case "Active":
      return {
        label: "Active",
        pillClass: "bg-blue-50 text-blue-700",
        dotClass: "bg-blue-500",
        description: "Verified record currently open and active.",
      };
    case "Settled":
      return {
        label: "Settled",
        pillClass: "bg-emerald-50 text-emerald-700",
        dotClass: "bg-emerald-500",
        description: "Verified record resolved and settled at the barangay.",
      };
    case "Under Mediation":
      return {
        label: "Under Mediation",
        pillClass: "bg-indigo-50 text-indigo-700",
        dotClass: "bg-indigo-500",
        description: "Verified record undergoing Lupon mediation proceedings.",
      };
    case "Endorsed to PNP":
      return {
        label: "Endorsed to PNP",
        pillClass: "bg-rose-50 text-rose-700",
        dotClass: "bg-rose-500",
        description: "Verified record escalated to PNP Mandaluyong.",
      };
    case "CFA Issued":
      return {
        label: "CFA Issued",
        pillClass: "bg-rose-50 text-rose-700",
        dotClass: "bg-rose-600",
        description: "Certificate to File Action issued for court/prosecutor filing.",
      };
    case "Referred External":
      return {
        label: "Referred External",
        pillClass: "bg-slate-100 text-slate-700",
        dotClass: "bg-slate-400",
        description: "Non-resident respondent referred to their home barangay.",
      };
    case "Closed":
      return {
        label: "Closed",
        pillClass: "bg-emerald-50/70 text-emerald-800",
        dotClass: "bg-emerald-500",
        description: "Verified record closed with no further barangay action required.",
      };
    case "Voided":
      return {
        label: "Voided",
        pillClass: "bg-slate-200/80 text-slate-600 line-through",
        dotClass: "bg-slate-500",
        description: "Record voided by the Barangay Captain.",
      };
    default:
      return {
        label: entry.status,
        pillClass: "bg-slate-100 text-slate-700",
        dotClass: "bg-slate-400",
        description: `Case status: ${entry.status}`,
      };
  }
}

function getTrackMeta(track: TriageTrack): {
  label: string;
  textClass: string;
  dotClass: string;
  description: string;
} {
  switch (track) {
    case "Lupon":
      return {
        label: "Lupon",
        textClass: "text-brand-muted",
        dotClass: "bg-brand-navy/60",
        description: "Katarungang Pambarangay mediation track.",
      };
    case "Bantay Bayan":
      return {
        label: "Bantay Bayan",
        textClass: "text-brand-muted",
        dotClass: "bg-amber-500/80",
        description: "Immediate barangay tanod / peace-and-order response.",
      };
    case "PNP Endorsement":
      return {
        label: "Endorsed to PNP",
        textClass: "text-rose-700",
        dotClass: "bg-rose-500",
        description: "Escalated to PNP Mandaluyong (severe offense or unidentified suspect).",
      };
    case "External Referral":
      return {
        label: "External Referral",
        textClass: "text-slate-600",
        dotClass: "bg-slate-400",
        description: "Referred outside Barangay Malamig jurisdiction.",
      };
  }
}

function AddressLine({
  formatted,
  needsReview,
  reviewTargetLabel,
}: {
  formatted: FormattedAddress;
  needsReview: boolean;
  reviewTargetLabel: string;
}) {
  return (
    <div
      className="flex items-start gap-1 text-xs text-brand-muted leading-[15px] min-w-0"
      title={formatted.tooltip}
    >
      {formatted.isMaskedOnly ? (
        <span className="inline-flex items-center gap-1 text-brand-muted/90 whitespace-nowrap">
          <Lock className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
          <span>Masked</span>
        </span>
      ) : (
        <span className="max-h-[30px] overflow-hidden break-words">
          {formatted.shortText}
        </span>
      )}
      {needsReview && (
        <span
          title={`${reviewTargetLabel} address uses an unlisted street ("Other") and needs staff review.`}
          className="inline-flex items-center text-amber-600 shrink-0 mt-0.5"
          aria-label={`${reviewTargetLabel} address needs review`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
        </span>
      )}
    </div>
  );
}

function RegistryContent() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";

  const { entries: allEntries, activeRole, refreshWorkspace } = useBiis();
  // Lupon Secretary only sees Under Mediation, Settled and CFA Issued cases.
  const entries = useMemo(
    () => allEntries.filter((e) => canViewCase(activeRole, e.status)),
    [allEntries, activeRole]
  );
  const canExport = can(activeRole, "export");
  const canSeeReviewFlag = can(activeRole, "overview_full"); // Captain
  const [query, setQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [trackFilter, setTrackFilter] = useState<string>("ALL");
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");
  const [jurisdictionFilter, setJurisdictionFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [showLegend, setShowLegend] = useState(false);

  const repeatMap = useMemo(() => {
    const clusters = computeRepeatRespondents(entries.filter((e) => e.status !== "Voided"));
    const map = new Map<string, number>();
    for (const c of clusters) {
      for (const e of c.entries) {
        map.set(e.id, c.entries.length);
      }
    }
    return map;
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    return entries.filter((entry) => {
      if (statusFilter !== "ALL" && entry.status !== statusFilter) return false;
      if (trackFilter !== "ALL" && entry.triageTrack !== trackFilter) return false;
      if (zoneFilter !== "ALL" && entry.locationZone !== zoneFilter) return false;
      if (jurisdictionFilter === "IN" && !entry.withinJurisdiction) return false;
      if (jurisdictionFilter === "OUT" && entry.withinJurisdiction) return false;

      if (!q) return true;

      const directHit =
        entry.entryNo.toLowerCase().includes(q) ||
        entry.logbookRef.toLowerCase().includes(q) ||
        entry.complainantName.toLowerCase().includes(q) ||
        entry.respondentName.toLowerCase().includes(q) ||
        entry.natureOfComplaint.toLowerCase().includes(q) ||
        entry.placeOfIncident.toLowerCase().includes(q) ||
        entry.statementOfComplaint.toLowerCase().includes(q) ||
        entry.dateFiled.includes(q);

      if (directHit) return true;

      // Fuzzy name match mimicking PostgreSQL pg_trgm
      if (q.length >= 3) {
        const respSim = entry.isUnidentified ? 0 : nameSimilarity(q, entry.respondentName);
        const compSim = nameSimilarity(q, entry.complainantName);
        return respSim >= 0.4 || compSim >= 0.4;
      }

      return false;
    });
  }, [entries, query, statusFilter, trackFilter, zoneFilter, jurisdictionFilter]);

  const hasFilters =
    query.trim() !== "" ||
    statusFilter !== "ALL" ||
    trackFilter !== "ALL" ||
    zoneFilter !== "ALL" ||
    jurisdictionFilter !== "ALL";

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedEntries = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const clearFilters = () => {
    setQuery("");
    setStatusFilter("ALL");
    setTrackFilter("ALL");
    setZoneFilter("ALL");
    setJurisdictionFilter("ALL");
    setPage(1);
  };

  const handleExport = () => {
    if (!canExport) return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (trackFilter !== "ALL") params.set("track", trackFilter);
    if (zoneFilter !== "ALL") params.set("zone", zoneFilter);
    if (jurisdictionFilter !== "ALL") params.set("jurisdiction", jurisdictionFilter);
    window.location.href = `/api/export/csv?${params.toString()}`;
    window.setTimeout(() => {
      refreshWorkspace();
    }, 1000);
  };

  const statuses: CaseStatus[] = (
    [
      "Active",
      "Under Mediation",
      "Settled",
      "Endorsed to PNP",
      "Referred External",
      "CFA Issued",
      "Closed",
      "Voided",
    ] as CaseStatus[]
  ).filter((s) => canViewCase(activeRole, s));
  const tracks: TriageTrack[] = [
    "Bantay Bayan",
    "Lupon",
    "PNP Endorsement",
    "External Referral",
  ];

  // Build compact numbered page list
  const pageNumbers = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i += 1) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safePage > 3) pages.push("ellipsis");
    for (
      let i = Math.max(2, safePage - 1);
      i <= Math.min(totalPages - 1, safePage + 1);
      i += 1
    ) {
      pages.push(i);
    }
    if (safePage < totalPages - 2) pages.push("ellipsis");
    pages.push(totalPages);
    return pages;
  }, [totalPages, safePage]);

  return (
    <div className="w-full space-y-5">
      {/* Toolbar & Filters */}
      <section className="swiss-grid-card p-5 border-t-4 border-t-brand-royal space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-brand-rule">
          <div>
            <span className="swiss-label">Potential Match &amp; Record Lookup</span>
            <h1 className="font-display text-xl font-bold text-brand-navy mt-0.5 flex flex-wrap items-baseline gap-2">
              <span>Blotter Registry</span>
              <span className="text-sm font-normal text-brand-muted tabular-nums">
                ({filtered.length} of {entries.length} records)
              </span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowLegend((v) => !v)}
              aria-expanded={showLegend}
              className={`h-9 px-3 border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                showLegend
                  ? "bg-brand-navy text-white border-brand-navy"
                  : "bg-white hover:bg-brand-gray border-brand-rule text-brand-muted hover:text-brand-navy"
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Status &amp; Track Guide
            </button>

            {canExport && (
              <button
                type="button"
                onClick={handleExport}
                className="h-9 px-3.5 bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Export Filtered CSV (Masked)
              </button>
            )}
          </div>
        </div>

        {/* Search Bar + Aligned Filter Row */}
        <div className="flex flex-col xl:flex-row xl:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-brand-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder='Search name (fuzzy: e.g. "Marco De La Cruz", "Denis"), entry #, or keyword...'
              className="w-full h-10 pl-9 pr-8 bg-brand-gray/70 focus:bg-white border border-brand-rule focus:border-brand-royal text-sm text-brand-navy placeholder:text-brand-muted/80 focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setPage(1);
                }}
                aria-label="Clear search text"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-muted hover:text-brand-navy p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:flex xl:items-center gap-2.5 shrink-0">
            <select
              aria-label="Filter by Status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 px-3 xl:w-[144px] bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
            >
              <option value="ALL">All Statuses</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Triage Track"
              value={trackFilter}
              onChange={(e) => {
                setTrackFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 px-3 xl:w-[152px] bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
            >
              <option value="ALL">All Triage Tracks</option>
              {tracks.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Location Zone"
              value={zoneFilter}
              onChange={(e) => {
                setZoneFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 px-3 xl:w-[156px] bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
            >
              <option value="ALL">All Zones</option>
              {MALAMIG_ZONES.map((z) => (
                <option key={z.id} value={z.name}>
                  {z.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Jurisdiction"
              value={jurisdictionFilter}
              onChange={(e) => {
                setJurisdictionFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 px-3 xl:w-[162px] bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
            >
              <option value="ALL">All Jurisdictions</option>
              <option value="IN">Resident (Brgy. Malamig)</option>
              <option value="OUT">Non-Resident (Referred)</option>
            </select>

            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="h-10 px-1.5 text-xs font-semibold text-brand-royal hover:text-brand-navy underline underline-offset-2 whitespace-nowrap text-left sm:text-center cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

        {/* Fuzzy Search Notice */}
        {query.trim().length >= 3 && (
          <p className="tabular-nums text-[11px] text-brand-royal">
            Fuzzy name matching active (trigram similarity enabled — catches spelling variants like
            &quot;Dela Cruz&quot; / &quot;De La Cruz&quot; &amp; &quot;Dennis&quot; / &quot;Denis&quot;).
          </p>
        )}

        {/* Compact Status & Triage Legend */}
        <div className="pt-2 border-t border-brand-rule/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-brand-muted">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="font-semibold uppercase tracking-wider text-[10px] text-brand-navy">
              Key:
            </span>
            <span
              className="inline-flex items-center gap-1.5"
              title="Verified record currently open and active"
            >
              <span className="w-2 h-2 rounded-full bg-blue-500" />
              Active
            </span>
            <span
              className="inline-flex items-center gap-1.5"
              title="OCR/draft entry awaiting staff verification against physical sheet"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Pending Verification
            </span>
            <span
              className="inline-flex items-center gap-1.5"
              title="Verified and resolved/settled at the barangay"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Verified / Settled
            </span>
            <span
              className="inline-flex items-center gap-1.5"
              title="Escalated to PNP Mandaluyong or CFA issued"
            >
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              Endorsed to PNP
            </span>
          </div>
          <span className="text-[11px] text-brand-muted">
            Hover any address, status, or warning icon for full details.
          </span>
        </div>

        {showLegend && (
          <div className="p-4 bg-brand-gray/60 border border-brand-rule grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="font-bold uppercase tracking-wider text-[10px] text-brand-navy mb-2">
                Workflow Status Badges
              </p>
              <ul className="space-y-1.5 text-brand-muted">
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    Pending Verification
                  </span>
                  Needs staff check against the handwritten blotter sheet.
                </li>
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                    Active
                  </span>
                  Verified case currently open for barangay action.
                </li>
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Settled / Closed
                  </span>
                  Verified case resolved or closed.
                </li>
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                    Under Mediation
                  </span>
                  Scheduled or ongoing Lupon mediation hearings.
                </li>
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                    Endorsed to PNP / CFA
                  </span>
                  Escalated to PNP Mandaluyong or issued Certificate to File Action.
                </li>
              </ul>
            </div>

            <div>
              <p className="font-bold uppercase tracking-wider text-[10px] text-brand-navy mb-2">
                Triage Tracks &amp; Row Indicators
              </p>
              <ul className="space-y-1.5 text-brand-muted">
                <li>
                  <strong className="text-brand-navy">• Lupon:</strong> Katarungang Pambarangay
                  mediation for resident disputes.
                </li>
                <li>
                  <strong className="text-brand-navy">• Bantay Bayan:</strong> Immediate barangay
                  tanod peace-and-order intervention.
                </li>
                <li>
                  <strong className="text-rose-700">• Endorsed to PNP:</strong> Severe offense or
                  unidentified suspect routed to PNP Mandaluyong.
                </li>
                <li>
                  <strong className="text-slate-700">• External Referral:</strong> Non-resident
                  respondent referred to home barangay.
                </li>
                <li className="pt-1 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    Warning icons flag an unlisted street (&quot;Other&quot;) needing review or an
                    incident date more than 1 year before filing.
                  </span>
                </li>
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Main Registry Table (Desktop) + Stacked Cards (Tablet & Mobile) */}
      <section className="swiss-grid-card w-full overflow-hidden">
        {/* Desktop Table */}
        <div className="hidden xl:block max-h-[calc(100vh-14rem)] overflow-y-auto">
          <table className="w-full table-fixed text-left border-collapse">
            <thead>
              <tr className="bg-brand-navy text-white text-[11px] uppercase tracking-wider">
                <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-3 font-bold w-[124px]">
                  Entry / Ref
                </th>
                <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-3 font-bold w-[118px]">
                  Incident Date
                </th>
                <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-3 font-bold">
                  Complainant
                </th>
                <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-3 font-bold w-[21%]">
                  Respondent
                </th>
                <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-3 font-bold">
                  Nature of Complaint
                </th>
                <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-3 font-bold w-[160px]">
                  Status
                </th>
                <th className="sticky top-0 z-10 bg-brand-navy py-3.5 px-3 font-bold text-right w-[72px]">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-rule/80 text-sm">
              {pagedEntries.map((entry, idx) => {
                const repeatCount = repeatMap.get(entry.id) ?? 0;
                const complainantLoc = formatDisplayAddress(
                  entry.complainantAddressParts,
                  entry.complainantAddress
                );
                const respondentLoc = entry.isUnidentified
                  ? {
                      shortText: "Unidentified (PNP)",
                      isMaskedOnly: false,
                      tooltip: "Unidentified suspect — endorsed to PNP Mandaluyong",
                    }
                  : formatDisplayAddress(
                      entry.respondentAddressParts,
                      entry.respondentAddress,
                      "No address"
                    );
                const complainantNeedsReview =
                  canSeeReviewFlag && Boolean(entry.complainantAddressParts?.streetOther);
                const respondentNeedsReview =
                  canSeeReviewFlag && Boolean(entry.respondentAddressParts?.streetOther);
                const placeNeedsReview =
                  canSeeReviewFlag &&
                  (Boolean(entry.placeOfIncidentParts?.streetOther) ||
                    (Boolean(entry.addressNeedsReview) &&
                      !complainantNeedsReview &&
                      !respondentNeedsReview));

                const dateOverOneYear = isIncidentMoreThanOneYearOld(
                  entry.incidentDate,
                  entry.dateFiled
                );
                const statusMeta = getPrimaryStatusMeta(entry);
                const trackMeta = getTrackMeta(entry.triageTrack);
                const statusTooltip = `${statusMeta.label} — ${statusMeta.description} Track: ${trackMeta.label} (${trackMeta.description})`;

                return (
                  <tr
                    key={entry.id}
                    className={`h-[72px] ${
                      idx % 2 === 1 ? "bg-brand-gray/35" : "bg-white"
                    } hover:bg-brand-royal/[0.06] transition-colors`}
                  >
                    {/* 1. Entry / Ref */}
                    <td className="py-2 px-3 align-middle">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="tabular-nums text-xs font-bold text-brand-navy whitespace-nowrap">
                            {entry.entryNo}
                          </span>
                          {entry.isLocked && (
                            <span
                              title="Record finalized and locked against edits"
                              aria-label="Record finalized and locked"
                              className="text-brand-muted/80 shrink-0"
                            >
                              <Lock className="w-3 h-3" />
                            </span>
                          )}
                          {entry.sourceMode === "ocr_assisted" && (
                            <span
                              title="Encoded using Scan Form (OCR Assist)"
                              aria-label="Encoded using OCR Assist"
                              className="text-brand-royal/80 shrink-0"
                            >
                              <ScanLine className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <span
                          className="tabular-nums text-xs text-brand-muted leading-[15px]"
                          title={`Physical logbook reference: ${entry.logbookRef}`}
                        >
                          {entry.logbookRef}
                        </span>
                      </div>
                    </td>

                    {/* 2. Incident Date */}
                    <td className="py-2 px-3 align-middle whitespace-nowrap">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-1">
                          <span
                            className="tabular-nums text-xs font-medium text-brand-navy"
                            title={`Incident date: ${formatReadableDate(entry.incidentDate)} · Filed: ${formatReadableDate(entry.dateFiled)}`}
                          >
                            {formatReadableDate(entry.incidentDate)}
                          </span>
                          {dateOverOneYear && (
                            <span
                              title={`Incident date (${formatReadableDate(entry.incidentDate)}) is more than 1 year before filing date (${formatReadableDate(entry.dateFiled)}). Check for entry error.`}
                              aria-label="Incident date is more than 1 year before filing date"
                              className="text-amber-600 shrink-0"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <span
                          className="tabular-nums text-xs text-brand-muted leading-[15px]"
                          title={`24-hour time: ${entry.incidentTime}`}
                        >
                          {formatReadableTime(entry.incidentTime)}
                        </span>
                      </div>
                    </td>

                    {/* 3. Complainant */}
                    <td className="py-2 px-3 align-middle">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div
                          className="text-xs font-semibold text-brand-navy leading-4 max-h-[32px] overflow-hidden break-words"
                          title={entry.complainantName}
                        >
                          {entry.complainantName}
                        </div>
                        <AddressLine
                          formatted={complainantLoc}
                          needsReview={complainantNeedsReview}
                          reviewTargetLabel="Complainant"
                        />
                      </div>
                    </td>

                    {/* 4. Respondent */}
                    <td className="py-2 px-3 align-middle">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div
                          className={`text-xs leading-4 max-h-[32px] overflow-hidden break-words ${
                            entry.isUnidentified
                              ? "tabular-nums font-bold text-[#9B1C48]"
                              : "font-semibold text-brand-navy"
                          }`}
                          title={entry.respondentName}
                        >
                          {entry.respondentName}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          {repeatCount >= 2 && (
                            <span
                              title={`Repeat respondent — ${repeatCount} linked records in blotter history`}
                              className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-red-50 text-red-700 text-[11px] font-semibold leading-none whitespace-nowrap shrink-0 tabular-nums"
                            >
                              {repeatCount} prior cases
                            </span>
                          )}
                          <AddressLine
                            formatted={respondentLoc}
                            needsReview={respondentNeedsReview}
                            reviewTargetLabel="Respondent"
                          />
                        </div>
                      </div>
                    </td>

                    {/* 5. Nature of Complaint */}
                    <td className="py-2 px-3 align-middle">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div
                          className="text-xs font-semibold text-brand-navy leading-4 max-h-[32px] overflow-hidden break-words"
                          title={entry.natureOfComplaint}
                        >
                          {entry.natureOfComplaint}
                        </div>
                        <div
                          className="flex items-start gap-1 text-xs text-brand-muted leading-[15px] min-w-0"
                          title={entry.locationZone}
                        >
                          <span className="max-h-[30px] overflow-hidden break-words">
                            {shortenZone(entry.locationZone)}
                          </span>
                          {placeNeedsReview && (
                            <span
                              title='Incident location uses an unlisted street ("Other") and needs staff review.'
                              aria-label="Incident location needs review"
                              className="text-amber-600 shrink-0 mt-0.5"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* 6. Status (Single primary badge + plain triage track line) */}
                    <td className="py-2 px-3 align-middle whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1" title={statusTooltip}>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold leading-tight ${statusMeta.pillClass}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dotClass}`}
                            aria-hidden="true"
                          />
                          {statusMeta.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium leading-tight pl-1 ${trackMeta.textClass}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${trackMeta.dotClass}`}
                            aria-hidden="true"
                          />
                          {trackMeta.label}
                        </span>
                      </div>
                    </td>

                    {/* 7. Action */}
                    <td className="py-2 px-3 align-middle text-right whitespace-nowrap">
                      <Link
                        href={`/blotter/${entry.id}`}
                        title={`View full record ${entry.entryNo}`}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-brand-royal hover:text-brand-navy hover:bg-brand-royal/10 rounded transition-colors group"
                      >
                        <span>View</span>
                        <ArrowRight
                          className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </Link>
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-brand-muted">
                    No blotter records matched your search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Tablet & Mobile Stacked Cards (No Horizontal Scroll) */}
        <div className="xl:hidden">
          <div className="bg-brand-navy text-white px-4 py-2.5 flex items-center justify-between text-[11px] uppercase tracking-wider font-bold">
            <span>Blotter Records</span>
            <span className="tabular-nums font-normal text-white/80">
              Page {safePage} of {totalPages}
            </span>
          </div>

          {pagedEntries.length > 0 ? (
            <div className="p-3 sm:p-4 bg-brand-gray/40 grid grid-cols-1 md:grid-cols-2 gap-3">
              {pagedEntries.map((entry) => {
                const repeatCount = repeatMap.get(entry.id) ?? 0;
                const respondentLoc = entry.isUnidentified
                  ? {
                      shortText: "Unidentified (PNP)",
                      isMaskedOnly: false,
                      tooltip: "Unidentified suspect — endorsed to PNP Mandaluyong",
                    }
                  : formatDisplayAddress(
                      entry.respondentAddressParts,
                      entry.respondentAddress,
                      "No address"
                    );
                const respondentNeedsReview =
                  canSeeReviewFlag && Boolean(entry.respondentAddressParts?.streetOther);
                const dateOverOneYear = isIncidentMoreThanOneYearOld(
                  entry.incidentDate,
                  entry.dateFiled
                );
                const statusMeta = getPrimaryStatusMeta(entry);
                const trackMeta = getTrackMeta(entry.triageTrack);

                return (
                  <article
                    key={entry.id}
                    className="bg-white border border-brand-rule p-4 flex flex-col justify-between gap-3 hover:border-brand-royal/60 transition-colors min-w-0"
                  >
                    {/* Card Top: Entry No + Date + Status Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="tabular-nums text-xs font-bold text-brand-navy">
                            {entry.entryNo}
                          </span>
                          {entry.isLocked && (
                            <span title="Record finalized and locked">
                              <Lock className="w-3 h-3 text-brand-muted" />
                            </span>
                          )}
                          {entry.sourceMode === "ocr_assisted" && (
                            <span title="Encoded using OCR Assist">
                              <ScanLine className="w-3 h-3 text-brand-royal" />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5 text-xs text-brand-muted tabular-nums">
                          <span>{formatReadableDate(entry.incidentDate)}</span>
                          <span>·</span>
                          <span>{formatReadableTime(entry.incidentTime)}</span>
                          {dateOverOneYear && (
                            <span
                              title={`Incident date (${formatReadableDate(entry.incidentDate)}) is more than 1 year before filing date (${formatReadableDate(entry.dateFiled)}). Check for entry error.`}
                              className="text-amber-600"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </div>

                      <span
                        title={`${statusMeta.label} — ${statusMeta.description}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${statusMeta.pillClass}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`}
                          aria-hidden="true"
                        />
                        {statusMeta.label}
                      </span>
                    </div>

                    {/* Card Body: Nature + Respondent */}
                    <div className="space-y-2 min-w-0">
                      <div>
                        <p className="text-sm font-semibold text-brand-navy leading-snug">
                          {entry.natureOfComplaint}
                        </p>
                        <p className="text-xs text-brand-muted" title={entry.locationZone}>
                          {shortenZone(entry.locationZone)}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-brand-rule/60">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-brand-muted">
                          Respondent
                        </span>
                        <p
                          className={`text-xs mt-0.5 ${
                            entry.isUnidentified
                              ? "tabular-nums font-bold text-[#9B1C48]"
                              : "font-semibold text-brand-navy"
                          }`}
                        >
                          {entry.respondentName}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {repeatCount >= 2 && (
                            <span
                              title={`Repeat respondent — ${repeatCount} linked records`}
                              className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-red-50 text-red-700 text-[11px] font-semibold leading-none tabular-nums"
                            >
                              {repeatCount} prior cases
                            </span>
                          )}
                          <AddressLine
                            formatted={respondentLoc}
                            needsReview={respondentNeedsReview}
                            reviewTargetLabel="Respondent"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Card Footer: Triage Track + View Action */}
                    <div className="pt-2.5 border-t border-brand-rule flex items-center justify-between gap-2">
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

                      <Link
                        href={`/blotter/${entry.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-brand-royal hover:text-brand-navy hover:bg-brand-royal/10 rounded transition-colors"
                      >
                        <span>View</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="py-12 px-4 text-center text-sm text-brand-muted">
              No blotter records matched your search or filter criteria.
            </div>
          )}
        </div>

        {/* Pagination & Rows Per Page Footer */}
        {filtered.length > 0 && (
          <div className="px-4 sm:px-5 py-3 border-t border-brand-rule bg-brand-gray/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-brand-muted tabular-nums">
                Showing {(safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, filtered.length)} of {filtered.length} records
              </span>
              <label className="inline-flex items-center gap-2 text-brand-muted">
                <span>Rows per page:</span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-8 px-2 bg-white border border-brand-rule text-xs font-semibold text-brand-navy tabular-nums focus:outline-none focus:border-brand-royal"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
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
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 bg-white border border-brand-rule font-semibold text-xs text-brand-navy hover:bg-brand-gray disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>

              <div className="hidden sm:flex items-center gap-1">
                {pageNumbers.map((item, i) =>
                  item === "ellipsis" ? (
                    <span key={`e-${i}`} className="px-1.5 text-brand-muted">
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPage(item)}
                      aria-current={item === safePage ? "page" : undefined}
                      className={`h-8 min-w-8 px-2 border text-xs font-semibold tabular-nums transition-colors ${
                        item === safePage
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
                {safePage} / {totalPages}
              </span>

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2.5 bg-white border border-brand-rule font-semibold text-xs text-brand-navy hover:bg-brand-gray disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function BlotterRegistryPage() {
  return (
    <Suspense
      fallback={
        <div className="swiss-grid-card p-8 tabular-nums text-xs text-brand-muted">
          Loading Barangay Malamig Blotter Registry...
        </div>
      }
    >
      <RegistryContent />
    </Suspense>
  );
}
