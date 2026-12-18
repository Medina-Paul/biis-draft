"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { BlotterEntry, TriageTrack } from "@/lib/types";

/**
 * Formats an ISO YYYY-MM-DD date string as "Dec 5, 2026" without UTC timezone shifts.
 */
export function formatReadableDate(isoDate: string): string {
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
export function formatReadableTime(time24: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(time24?.trim() ?? "");
  if (!match) return time24 || "—";
  const hour24 = Number(match[1]);
  const minute = match[2];
  if (Number.isNaN(hour24) || hour24 > 23) return time24;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${minute} ${suffix}`;
}

export interface PrimaryStatusMeta {
  label: string;
  pillClass: string;
  dotClass: string;
  description: string;
}

/**
 * Calm, soft-tint status badge metadata shared by Blotter Registry and Overview.
 * Active = blue, Pending Verification = amber, Verified/Settled = green,
 * Endorsed to PNP / CFA = rose/red, Referred External = neutral gray.
 */
export function getPrimaryStatusMeta(entry: BlotterEntry): PrimaryStatusMeta {
  if (entry.verificationStatus === "Pending Verification") {
    return {
      label: "Pending Verification",
      pillClass: "bg-amber-50 text-amber-800",
      dotClass: "bg-amber-500",
      description: `Case status is ${entry.status}; awaiting staff verification against the physical blotter form.`,
    };
  }

  switch (entry.status) {
    case "Draft":
      return {
        label: "Draft",
        pillClass: "bg-slate-100 text-slate-600",
        dotClass: "bg-slate-400",
        description: "Incomplete blotter draft not yet finalized.",
      };
    case "Pending":
      return {
        label: "Pending",
        pillClass: "bg-blue-50 text-blue-700",
        dotClass: "bg-blue-500",
        description: "Verified record currently open and pending action.",
      };
    case "Referred":
      return {
        label: "Referred",
        pillClass: "bg-indigo-50 text-indigo-700",
        dotClass: "bg-indigo-500",
        description: entry.referredTo
          ? `Referred to ${entry.referredTo}.`
          : "Referred to Lupon, Police, or an external office.",
      };
    case "Resolved":
      return {
        label: "Resolved",
        pillClass: "bg-emerald-50 text-emerald-700",
        dotClass: "bg-emerald-500",
        description: "Case resolved (settled, closed, or CFA issued in remarks).",
      };
    case "Withdrawn":
      return {
        label: "Withdrawn",
        pillClass: "bg-slate-100 text-slate-700",
        dotClass: "bg-slate-400",
        description: "Complaint withdrawn by the complainant.",
      };
    case "Voided":
      return {
        label: "Voided",
        pillClass: "bg-slate-200/80 text-slate-600 line-through",
        dotClass: "bg-slate-500",
        description: "Record voided by the Barangay Captain.",
      };
    case "Discarded":
      return {
        label: "Discarded",
        pillClass: "bg-slate-100 text-slate-500 line-through",
        dotClass: "bg-slate-400",
        description: "Draft or duplicate entry discarded.",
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

export interface TrackSublabelMeta {
  label: string;
  textClass: string;
  dotClass: string;
  description: string;
}

export function getTrackMeta(track: TriageTrack | string): TrackSublabelMeta {
  const normalized = (track ?? "").trim();
  switch (normalized) {
    case "Lupon":
      return {
        label: "Lupon",
        textClass: "text-brand-muted",
        dotClass: "bg-brand-navy/55",
        description: "Referred to Lupon Tagapamayapa (barangay mediation committee).",
      };
    case "Bantay Bayan":
      return {
        label: "Bantay Bayan",
        textClass: "text-brand-muted",
        dotClass: "bg-amber-500/80",
        description: "Immediate barangay tanod / peace-and-order response.",
      };
    case "Police":
    case "PNP Endorsement":
      return {
        label: "Police",
        textClass: "text-brand-muted",
        dotClass: "bg-rose-500/80",
        description: "Referred to Police / PNP Mandaluyong.",
      };
    case "External Referral":
      return {
        label: "External",
        textClass: "text-brand-muted",
        dotClass: "bg-slate-400",
        description: "Referred outside Barangay Malamig jurisdiction.",
      };
    default:
      return {
        label: normalized || "External",
        textClass: "text-brand-muted",
        dotClass: "bg-slate-400",
        description: normalized
          ? `Referred to ${normalized}.`
          : "Referred to external office.",
      };
  }
}

/**
 * Finds the staff member's full name (Captain, Desk Officer, or Lupon) who
 * resolved or handled the closing status of a case.
 */
export function getResolvedByName(entry: BlotterEntry): string | null {
  if (entry.status !== "Resolved" && entry.status !== "Withdrawn") return null;

  const history = entry.statusHistory ?? [];
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (
      h.kind === "status" &&
      ["Resolved", "Withdrawn", "Settled", "Closed", "CFA Issued"].includes(h.to) &&
      h.actor &&
      h.actor !== "System Migration"
    ) {
      return h.actor;
    }
  }

  for (let i = entry.updates.length - 1; i >= 0; i--) {
    const u = entry.updates[i];
    if (u.author && u.author !== "System Migration") {
      return u.author;
    }
  }

  return entry.verifiedBy || entry.encodedBy || null;
}

/**
 * Returns the handler/resolver/referral sublabel for a row:
 * - Resolved / Withdrawn -> "By <Staff Full Name>"
 * - Referred -> "To <Referral Office>"
 * - Pending / Draft -> "By <Encoded By Staff Full Name>"
 */
export function getNonRedundantTrackMeta(
  entry: BlotterEntry,
  _primaryLabel: string
): TrackSublabelMeta | null {
  if (entry.status === "Resolved" || entry.status === "Withdrawn") {
    const resolver = getResolvedByName(entry);
    if (resolver) {
      return {
        label: `By ${resolver}`,
        textClass: "text-brand-muted",
        dotClass: entry.status === "Resolved" ? "bg-emerald-500/80" : "bg-slate-400",
        description:
          entry.status === "Resolved"
            ? `Case resolved with assistance from ${resolver}.`
            : `Case marked withdrawn by ${resolver}.`,
      };
    }
  }

  if (entry.status === "Referred") {
    const target = entry.referredTo?.trim() || entry.triageTrack;
    if (!target) return null;
    const base = getTrackMeta(target);
    return {
      ...base,
      label: `To ${base.label}`,
    };
  }

  if (entry.encodedBy) {
    return {
      label: `By ${entry.encodedBy}`,
      textClass: "text-brand-muted",
      dotClass: "bg-brand-navy/55",
      description: `Encoded / assisted by ${entry.encodedBy}.`,
    };
  }

  const target = entry.referredTo?.trim() || entry.triageTrack;
  if (!target) return null;
  return getTrackMeta(target);
}

/** Standalone soft-tint status badge pill (used in table cells and mobile cards). */
export function BlotterStatusPill({ entry }: { entry: BlotterEntry }) {
  const statusMeta = getPrimaryStatusMeta(entry);
  return (
    <span
      title={`${statusMeta.label} — ${statusMeta.description}`}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold leading-tight shrink-0 ${statusMeta.pillClass}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dotClass}`}
        aria-hidden="true"
      />
      {statusMeta.label}
    </span>
  );
}

/**
 * Merged Status + Triage Track cell (max 2 lines):
 * Line 1: soft-tint workflow status badge
 * Line 2 (when non-redundant): small muted dot-prefixed triage track text
 */
export function BlotterStatusCell({ entry }: { entry: BlotterEntry }) {
  const statusMeta = getPrimaryStatusMeta(entry);
  const trackMeta = getNonRedundantTrackMeta(entry, statusMeta.label);
  const fullTrackMeta = getTrackMeta(entry.triageTrack);
  const tooltip = `${statusMeta.label} — ${statusMeta.description} Track: ${entry.triageTrack} (${fullTrackMeta.description})`;

  return (
    <div className="flex flex-col items-start gap-1" title={tooltip}>
      <span
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold leading-tight ${statusMeta.pillClass}`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dotClass}`}
          aria-hidden="true"
        />
        {statusMeta.label}
      </span>
      {trackMeta && (
        <span
          className={`inline-flex items-center gap-1.5 text-[11px] font-medium leading-tight pl-1 ${trackMeta.textClass}`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${trackMeta.dotClass}`}
            aria-hidden="true"
          />
          {trackMeta.label}
        </span>
      )}
    </div>
  );
}

/** Compact "View →" text button shared by Blotter Registry and Overview tables. */
export function BlotterViewLink({
  id,
  entryNo,
}: {
  id: string;
  entryNo: string;
}) {
  return (
    <Link
      href={`/blotter/${id}`}
      title={`View full record ${entryNo}`}
      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-brand-royal hover:text-brand-navy hover:bg-brand-royal/10 rounded transition-colors group"
    >
      <span>View</span>
      <ArrowRight
        className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}
