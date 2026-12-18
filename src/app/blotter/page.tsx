"use client";

import React, { Suspense, useMemo, useState } from "react";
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
import {
  BlotterStatusCell,
  BlotterStatusPill,
  BlotterViewLink,
  formatReadableDate,
  formatReadableTime,
  getNonRedundantTrackMeta,
  getPrimaryStatusMeta,
} from "@/components/BlotterTablePrimitives";
import { STREET_OUTSIDE } from "@/lib/address";
import { computeRepeatRespondents, nameSimilarity } from "@/lib/fuzzy-match";
import { MALAMIG_ZONES } from "@/lib/malamig-zones";
import { can, canViewCase } from "@/lib/permissions";
import { maskEntryAddress } from "@/lib/privacy";
import {
  ALL_CASE_STATUSES,
  isInactiveCaseStatus,
  type AddressParts,
  type CaseStatus,
  type TriageTrack,
} from "@/lib/types";

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50] as const;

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
  const initialStatus = searchParams.get("status") ?? "ALL";
  const initialTrack = searchParams.get("track") ?? "ALL";

  const { entries: allEntries, verifiedEntries, activeRole, refreshWorkspace } = useBiis();
  // Lupon Secretary only sees cases with status Referred to Lupon.
  const entries = useMemo(
    () =>
      allEntries.filter((e) =>
        canViewCase(activeRole, e.status, e.referredTo, e.triageTrack)
      ),
    [allEntries, activeRole]
  );
  const canExport = can(activeRole, "export");
  const canSeeReviewFlag = can(activeRole, "verify"); // Desk Officer & Captain
  const [query, setQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [trackFilter, setTrackFilter] = useState<string>(initialTrack);
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");
  const [jurisdictionFilter, setJurisdictionFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(5);
  const [showLegend, setShowLegend] = useState(false);
  const [showRepeats, setShowRepeats] = useState(false);

  // Repeat Flags + Repeat Respondents (moved from Overview; same Captain-only access).
  const canSeeRepeatFlags = can(activeRole, "overview_full");
  const repeatRespondents = useMemo(
    () =>
      canSeeRepeatFlags
        ? computeRepeatRespondents(
            verifiedEntries.filter((e) => !isInactiveCaseStatus(e.status))
          )
        : [],
    [canSeeRepeatFlags, verifiedEntries]
  );

  const repeatMap = useMemo(() => {
    const clusters = computeRepeatRespondents(
      entries.filter((e) => !isInactiveCaseStatus(e.status))
    );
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
      if (statusFilter === "Pending Verification") {
        if (
          entry.verificationStatus !== "Pending Verification" ||
          isInactiveCaseStatus(entry.status)
        ) {
          return false;
        }
      } else if (statusFilter !== "ALL" && entry.status !== statusFilter) {
        return false;
      }
      if (trackFilter !== "ALL") {
        const target = trackFilter.toLowerCase();
        const ref = (entry.referredTo ?? "").toLowerCase();
        const trk = (entry.triageTrack ?? "").toLowerCase();
        const isPoliceMatch =
          (target === "police" || target === "pnp endorsement") &&
          (ref === "police" || ref.includes("pnp") || trk === "police" || trk === "pnp endorsement");
        const isExternalMatch =
          target === "external referral" &&
          ((ref !== "" && ref !== "lupon" && !ref.includes("lupon") && ref !== "police" && !ref.includes("pnp") && ref !== "bantay bayan") ||
            trk === "external referral");
        if (!isPoliceMatch && !isExternalMatch && ref !== target && trk !== target) {
          return false;
        }
      }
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

  const statuses: CaseStatus[] =
    activeRole === "lupon" ? ["Referred"] : [...ALL_CASE_STATUSES];
  const tracks: TriageTrack[] = [
    "Bantay Bayan",
    "Lupon",
    "Police",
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
          <h1 className="font-display text-xl font-bold text-brand-navy flex flex-wrap items-baseline gap-2">
            <span>Blotter Records</span>
            <span className="text-sm font-normal text-brand-muted tabular-nums">
              ({filtered.length} of {entries.length})
            </span>
          </h1>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowLegend((v) => !v)}
              aria-expanded={showLegend}
              className={`h-9 px-3 rounded-md border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                showLegend
                  ? "bg-brand-navy text-white border-brand-navy"
                  : "bg-white hover:bg-brand-gray border-brand-rule text-brand-muted hover:text-brand-navy"
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Legend
            </button>

            {canExport && (
              <button
                type="button"
                onClick={handleExport}
                className="h-9 px-3.5 rounded-md bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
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
              placeholder="Search name, entry #, or keyword..."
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
              {canSeeReviewFlag && (
                <option value="Pending Verification">Pending Verification</option>
              )}
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Handled By"
              value={trackFilter}
              onChange={(e) => {
                setTrackFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 px-3 xl:w-[152px] bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
            >
              <option value="ALL">All Handlers</option>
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
              aria-label="Filter by Area"
              value={jurisdictionFilter}
              onChange={(e) => {
                setJurisdictionFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 px-3 xl:w-[162px] bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
            >
              <option value="ALL">All Areas</option>
              <option value="IN">Inside Brgy. Malamig</option>
              <option value="OUT">Outside Brgy. Malamig</option>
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

        {/* Similar-Name Search Notice */}
        {query.trim().length >= 3 && (
          <p className="tabular-nums text-[11px] text-brand-royal">
            Showing similar name spellings too (e.g. &quot;Dela Cruz&quot; / &quot;De La Cruz&quot; &amp; &quot;Dennis&quot; / &quot;Denis&quot;).
          </p>
        )}

        {/* Compact Status Legend (scoped to what the current role can view) */}
        <div className="pt-2 border-t border-brand-rule/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-brand-muted">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="font-semibold uppercase tracking-wider text-[10px] text-brand-navy">
              Key:
            </span>
            {activeRole === "lupon" ? (
              <>
                <span
                  className="inline-flex items-center gap-1.5"
                  title="Cases referred to the Lupon Tagapamayapa for mediation"
                >
                  <span className="w-2 h-2 rounded-full bg-indigo-500" />
                  Referred (Lupon)
                </span>
              </>
            ) : (
              <>
                <span
                  className="inline-flex items-center gap-1.5"
                  title="Verified record currently open and pending action"
                >
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  Pending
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
                  title="Referred to Lupon, Police, or external office"
                >
                  <span className="w-2 h-2 rounded-full bg-indigo-500" />
                  Referred
                </span>
                <span
                  className="inline-flex items-center gap-1.5"
                  title="Case resolved (settled, closed, or CFA issued in remarks)"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Resolved
                </span>
                <span
                  className="inline-flex items-center gap-1.5"
                  title="Complaint withdrawn by complainant"
                >
                  <span className="w-2 h-2 rounded-full bg-slate-400" />
                  Withdrawn
                </span>
              </>
            )}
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
                    Pending
                  </span>
                  Verified case currently open for barangay action.
                </li>
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                    Referred
                  </span>
                  Referred to Lupon, Police, or an external office/barangay.
                </li>
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Resolved
                  </span>
                  Case resolved (settled, closed, or CFA issued noted in remarks).
                </li>
                <li>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[11px] mr-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                    Withdrawn / Draft / Discarded / Voided
                  </span>
                  Withdrawn by complainant, saved as draft, discarded, or voided by the Captain.
                </li>
              </ul>
            </div>

            <div>
              <p className="font-bold uppercase tracking-wider text-[10px] text-brand-navy mb-2">
                Handlers &amp; Row Indicators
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
                  <strong className="text-rose-700">• Police:</strong> Severe offense or
                  unknown person referred to Police / PNP Mandaluyong.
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

      {/* Repeat Flags + Repeat Respondents (Captain only) */}
      {canSeeRepeatFlags && (
        <section className="bg-white border border-brand-rule border-t-4 border-t-[#DC2626]">
          <div className="p-4 xl:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <p className="tabular-nums text-3xl font-bold text-brand-navy">
                {String(repeatRespondents.length).padStart(2, "0")}
              </p>
              <div>
                <span className="swiss-label leading-tight">Repeat Flags</span>
                <p className="text-[11px] text-brand-muted mt-0.5 leading-tight">
                  Similar matched names
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowRepeats((v) => !v)}
              aria-expanded={showRepeats}
              aria-controls="repeat-respondents-panel"
              className={`h-9 px-3 rounded-md border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                showRepeats
                  ? "bg-brand-navy text-white border-brand-navy"
                  : "bg-white hover:bg-brand-gray border-brand-rule text-brand-muted hover:text-brand-navy"
              }`}
            >
              {showRepeats ? "Hide Repeat Respondents" : "Show Repeat Respondents"}
            </button>
          </div>

          {showRepeats && (
            <div id="repeat-respondents-panel" className="border-t border-brand-rule p-4 xl:p-5">
              <div className="flex items-center justify-between gap-3 mb-2">
                <h2 className="font-display text-[17px] leading-snug font-semibold text-brand-navy">
                  Repeat Respondents
                </h2>
                <span className="text-xs font-medium text-brand-muted tabular-nums">
                  {repeatRespondents.length} flagged
                </span>
              </div>

              {repeatRespondents.length === 0 ? (
                <p className="text-sm text-brand-muted text-center py-6">
                  No repeat respondent clusters detected.
                </p>
              ) : (
                <div className="max-h-[340px] overflow-y-auto divide-y divide-brand-rule/80 -mx-1 px-1">
                  {repeatRespondents.map((cluster) => (
                    <div key={cluster.canonicalName} className="py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className="text-sm font-semibold text-brand-navy leading-snug break-words min-w-0"
                          title={cluster.canonicalName}
                        >
                          {cluster.canonicalName}
                        </p>
                        <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0">
                          {cluster.entries.length} cases
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium whitespace-nowrap">
                          {cluster.pendingCount > 0
                            ? `${cluster.pendingCount} pending/active`
                            : "All resolved"}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setQuery(cluster.canonicalName);
                            setPage(1);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-royal hover:text-brand-navy transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <span>Inspect</span>
                          <ArrowRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>

                      {cluster.variants.length > 1 && (
                        <p
                          className="text-[11px] text-brand-muted leading-snug break-words"
                          title={`Spellings: ${cluster.variants.join(" / ")}`}
                        >
                          Also spelled: {cluster.variants.join(" / ")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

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
                      shortText: "Unknown Person (PNP)",
                      isMaskedOnly: false,
                      tooltip: "Unknown person — endorsed to PNP Mandaluyong",
                    }
                  : formatDisplayAddress(
                      entry.respondentAddressParts,
                      entry.respondentAddress,
                      "No address"
                    );
                const addressFlagged = entry.addressNeedsReview !== false;
                const complainantNeedsReview =
                  canSeeReviewFlag &&
                  addressFlagged &&
                  Boolean(entry.complainantAddressParts?.streetOther);
                const respondentNeedsReview =
                  canSeeReviewFlag &&
                  addressFlagged &&
                  Boolean(entry.respondentAddressParts?.streetOther);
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
                              {repeatCount} total cases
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
                          {entry.natureOfComplaint.replaceAll("/", "/\u200B")}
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

                    {/* 6. Status (Single primary badge + non-redundant triage track line) */}
                    <td className="py-2 px-3 align-middle whitespace-nowrap">
                      <BlotterStatusCell entry={entry} />
                    </td>

                    {/* 7. Action */}
                    <td className="py-2 px-3 align-middle text-right whitespace-nowrap">
                      <BlotterViewLink id={entry.id} entryNo={entry.entryNo} />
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
                      shortText: "Unknown Person (PNP)",
                      isMaskedOnly: false,
                      tooltip: "Unknown person — endorsed to PNP Mandaluyong",
                    }
                  : formatDisplayAddress(
                      entry.respondentAddressParts,
                      entry.respondentAddress,
                      "No address"
                    );
                const respondentNeedsReview =
                  canSeeReviewFlag &&
                  entry.addressNeedsReview !== false &&
                  Boolean(entry.respondentAddressParts?.streetOther);
                const dateOverOneYear = isIncidentMoreThanOneYearOld(
                  entry.incidentDate,
                  entry.dateFiled
                );
                const statusMeta = getPrimaryStatusMeta(entry);
                const trackMeta = getNonRedundantTrackMeta(entry, statusMeta.label);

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

                      <BlotterStatusPill entry={entry} />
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
                              {repeatCount} total cases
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
                        <span className="text-xs text-brand-muted">{entry.logbookRef}</span>
                      )}

                      <BlotterViewLink id={entry.id} entryNo={entry.entryNo} />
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
          Loading Barangay Malamig Blotter Records...
        </div>
      }
    >
      <RegistryContent />
    </Suspense>
  );
}
