"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Download,
  Lock,
  ScanLine,
  Search,
  X,
} from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { StatusBadge, TrackBadge, VerificationBadge } from "@/components/StatusBadge";
import { computeRepeatRespondents, nameSimilarity } from "@/lib/fuzzy-match";
import { MALAMIG_ZONES } from "@/lib/malamig-zones";
import { can, canViewCase } from "@/lib/permissions";
import { maskEntryAddress } from "@/lib/privacy";
import type { CaseStatus, TriageTrack } from "@/lib/types";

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
  const PAGE_SIZE = 15;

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

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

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

  return (
    <div className="space-y-6">
      {/* Swiss Search & Filter Control Grid */}
      <section className="swiss-grid-card p-5 border-t-4 border-t-brand-royal">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-brand-rule">
          <div>
            <span className="swiss-label">Potential Match & Record Lookup</span>
            <h1 className="font-display text-xl font-bold text-brand-navy mt-0.5">
              Blotter Registry ({filtered.length} of {entries.length} records)
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="h-9 px-3 bg-white hover:bg-brand-gray border border-brand-rule text-xs tabular-nums font-semibold text-brand-muted inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
            {canExport && (
              <button
                type="button"
                onClick={handleExport}
                className="h-9 px-3.5 bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export Filtered CSV (masked)
              </button>
            )}
          </div>
        </div>

        {/* Search Bar + Selectors */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-brand-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search name (fuzzy: e.g. "Marco De La Cruz", "Denis"), entry #, or keyword...'
              className="w-full h-10 pl-9 pr-3 bg-brand-gray focus:bg-white border border-brand-rule focus:border-brand-royal text-sm text-brand-navy focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="md:col-span-2 h-10 px-2.5 bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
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
            onChange={(e) => setTrackFilter(e.target.value)}
            className="md:col-span-2 h-10 px-2.5 bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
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
            onChange={(e) => setZoneFilter(e.target.value)}
            className="md:col-span-2 h-10 px-2.5 bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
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
            onChange={(e) => setJurisdictionFilter(e.target.value)}
            className="md:col-span-1 h-10 px-2 bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
          >
            <option value="ALL">Jur: All</option>
            <option value="IN">Brgy. Malamig</option>
            <option value="OUT">Referred Out</option>
          </select>
        </div>

        {query.trim().length >= 3 && (
          <p className="mt-2.5 tabular-nums text-[11px] text-brand-royal">
            Fuzzy name matching active (trigram similarity enabled — catches spelling variants like &quot;Dela Cruz&quot; / &quot;De La Cruz&quot; &amp; &quot;Dennis&quot; / &quot;Denis&quot;).
          </p>
        )}
      </section>

      {/* High-Contrast Swiss Table */}
      <section className="swiss-grid-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-brand-navy text-white text-[11px] tabular-nums uppercase tracking-wider">
                <th className="py-3 px-3 font-bold">Entry / Ref</th>
                <th className="py-3 px-3 font-bold">Incident</th>
                <th className="py-3 px-3 font-bold">Complainant</th>
                <th className="py-3 px-3 font-bold">Respondent</th>
                <th className="py-3 px-3 font-bold">Nature & Zone</th>
                <th className="py-3 px-3 font-bold">Triage / Status</th>
                <th className="py-3 px-3 font-bold text-right">Record</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-rule text-sm">
              {pagedEntries.map((entry, idx) => {
                const repeatCount = repeatMap.get(entry.id) ?? 0;
                return (
                  <tr
                    key={entry.id}
                    className={`${
                      idx % 2 === 1 ? "bg-brand-gray/50" : "bg-white"
                    } hover:bg-brand-gray transition-colors`}
                  >
                    <td className="py-3 px-3 whitespace-nowrap align-top">
                      <div className="flex items-center gap-1.5">
                        <span className="tabular-nums text-xs font-bold text-brand-navy">
                          {entry.entryNo}
                        </span>
                        {entry.isLocked && (
                          <span title="Finalized & Locked">
                            <Lock className="w-3 h-3 text-brand-muted" />
                          </span>
                        )}
                        {entry.sourceMode === "ocr_assisted" && (
                          <span title="OCR-Assisted Encoding">
                            <ScanLine className="w-3 h-3 text-brand-royal" />
                          </span>
                        )}
                      </div>
                      <span className="block tabular-nums text-[10px] text-brand-muted mt-0.5">
                        {entry.logbookRef}
                      </span>
                      {canSeeReviewFlag && entry.addressNeedsReview && (
                        <span className="mt-1 inline-block px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#FEF6E7] text-[#92400E] border border-[#D97706]">
                          Address needs review
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap align-top tabular-nums text-xs text-brand-muted tabular-nums">
                      <div>{entry.incidentDate}</div>
                      <div className="text-[10px]">{entry.incidentTime}</div>
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="font-medium text-xs text-brand-navy">
                        {entry.complainantName}
                      </div>
                      <div className="text-[11px] text-brand-muted max-w-[155px] truncate">
                        {maskEntryAddress(entry.complainantAddressParts, entry.complainantAddress)}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={
                            entry.isUnidentified
                              ? "tabular-nums text-xs font-bold text-[#9B1C48]"
                              : "font-medium text-xs text-brand-navy"
                          }
                        >
                          {entry.respondentName}
                        </span>
                        {repeatCount >= 2 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] tabular-nums font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {repeatCount}x
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-brand-muted max-w-[155px] truncate">
                        {entry.isUnidentified
                          ? "Unidentified (PNP)"
                          : entry.respondentAddress
                          ? maskEntryAddress(entry.respondentAddressParts, entry.respondentAddress)
                          : "Address not provided"}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="font-semibold text-xs text-brand-navy">
                        {entry.natureOfComplaint}
                      </div>
                      <div className="text-[11px] text-brand-muted max-w-[165px] truncate">
                        {entry.locationZone}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <TrackBadge track={entry.triageTrack} />
                        <StatusBadge status={entry.status} />
                        <VerificationBadge status={entry.verificationStatus} />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right align-top whitespace-nowrap">
                      <Link
                        href={`/blotter/${entry.id}`}
                        className="inline-block px-2.5 py-1.5 bg-white hover:bg-brand-navy text-brand-navy hover:text-white border border-brand-navy tabular-nums text-[11px] font-bold uppercase tracking-wider transition-colors"
                      >
                        View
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
        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-brand-rule bg-brand-gray/40 flex items-center justify-between text-xs">
            <span className="text-brand-muted tabular-nums">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of{" "}
              {filtered.length} records (Page {safePage} of {totalPages})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-3 bg-white border border-brand-rule font-bold uppercase tracking-wider text-[11px] text-brand-navy hover:bg-brand-gray disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-3 bg-white border border-brand-rule font-bold uppercase tracking-wider text-[11px] text-brand-navy hover:bg-brand-gray disabled:opacity-40"
              >
                Next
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
