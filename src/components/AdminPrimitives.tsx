"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Info, Lock } from "lucide-react";
import type { AuditLogEntry } from "@/lib/types";

interface AdminCardProps {
  category?: string;
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  noBodyPadding?: boolean;
  children: React.ReactNode;
}

/**
 * Shared card shell matching Overview, Blotter Registry, Record Detail, and Hotspot Map.
 */
export function AdminCard({
  category,
  title,
  subtitle,
  rightSlot,
  noBodyPadding = false,
  children,
}: AdminCardProps) {
  return (
    <section className="bg-white border border-brand-rule rounded-lg overflow-hidden flex flex-col h-full min-w-0">
      <header className="px-6 pt-5 pb-4 border-b border-brand-rule shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            {category && (
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted leading-none mb-1.5">
                {category}
              </span>
            )}
            <h2 className="font-display text-[17px] leading-snug font-semibold text-brand-navy">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-brand-muted mt-1 leading-relaxed">{subtitle}</p>
            )}
          </div>
          {rightSlot && <div className="shrink-0 flex items-center gap-2">{rightSlot}</div>}
        </div>
      </header>

      <div
        className={
          noBodyPadding
            ? "flex-1 flex flex-col min-w-0"
            : "p-6 flex-1 flex flex-col min-w-0"
        }
      >
        {children}
      </div>
    </section>
  );
}

interface InfoBarProps {
  tone: "info" | "amber" | "green" | "muted";
  icon?: "info" | "warning" | "check" | "lock";
  children: React.ReactNode;
  role?: string;
}

const INFO_BAR_STYLES: Record<InfoBarProps["tone"], string> = {
  info: "bg-blue-50/70 border-blue-200/80 text-blue-900",
  amber: "bg-amber-50 border-amber-200/80 text-amber-900",
  green: "bg-emerald-50 border-emerald-200/80 text-emerald-900",
  muted: "bg-slate-50 border-brand-rule/80 text-brand-muted",
};

const INFO_ICON_STYLES: Record<InfoBarProps["tone"], string> = {
  info: "text-brand-royal",
  amber: "text-amber-600",
  green: "text-emerald-600",
  muted: "text-brand-muted",
};

/** Slim info/notice bar consistent with the Hotspot Map privacy notice. */
export function InfoBar({ tone, icon = "info", children, role }: InfoBarProps) {
  const IconComp =
    icon === "warning"
      ? AlertTriangle
      : icon === "check"
      ? CheckCircle2
      : icon === "lock"
      ? Lock
      : Info;

  return (
    <div
      role={role}
      className={`px-3.5 py-2.5 rounded-md border flex items-start gap-2.5 text-xs leading-relaxed ${INFO_BAR_STYLES[tone]}`}
    >
      <IconComp className={`w-4 h-4 shrink-0 mt-0.5 ${INFO_ICON_STYLES[tone]}`} aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

interface ToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  ariaLabel: string;
}

/** Accessible toggle switch with an Enabled / Disabled label beside it. */
export function ToggleSwitch({
  checked,
  disabled = false,
  onChange,
  ariaLabel,
}: ToggleSwitchProps) {
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0">
      <span
        className={`text-xs font-medium tabular-nums w-14 text-right ${
          checked ? "text-emerald-700" : "text-brand-muted"
        }`}
      >
        {checked ? "Enabled" : "Disabled"}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={onChange}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${
          checked ? "bg-emerald-600" : "bg-slate-300"
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

export type AuditActionCategory = "auth" | "view" | "edit" | "verify" | "critical";

export interface AuditActionMeta {
  label: string;
  category: AuditActionCategory;
  pillClass: string;
  dotClass: string;
  description: string;
}

const CATEGORY_STYLE: Record<AuditActionCategory, { pillClass: string; dotClass: string }> = {
  auth: { pillClass: "bg-slate-100 text-slate-700", dotClass: "bg-slate-400" },
  view: { pillClass: "bg-blue-50 text-blue-700", dotClass: "bg-blue-500" },
  edit: { pillClass: "bg-amber-50 text-amber-800", dotClass: "bg-amber-500" },
  verify: { pillClass: "bg-emerald-50 text-emerald-700", dotClass: "bg-emerald-500" },
  critical: { pillClass: "bg-rose-50 text-rose-700", dotClass: "bg-rose-500" },
};

const AUDIT_ACTION_MAP: Record<
  AuditLogEntry["action"],
  { label: string; category: AuditActionCategory; description: string }
> = {
  LOGIN_SUCCESS: { label: "Login", category: "auth", description: "Staff authentication succeeded." },
  LOGOUT: { label: "Logout", category: "auth", description: "Staff signed out of session." },
  PASSWORD_CHANGED: {
    label: "Password changed",
    category: "auth",
    description: "Staff member updated their password.",
  },
  VIEW_RECORD: {
    label: "View record",
    category: "view",
    description: "Opened a blotter record detail.",
  },
  VIEW_SENSITIVE: {
    label: "View sensitive",
    category: "view",
    description: "Revealed masked personal details with a logged reason.",
  },
  PRINT_EXTRACT: {
    label: "Print extract",
    category: "view",
    description: "Printed an official blotter extract or monthly summary.",
  },
  EXPORT_REPORT: {
    label: "Export report",
    category: "view",
    description: "Exported a summary report.",
  },
  EXPORT_CSV: {
    label: "Export CSV",
    category: "view",
    description: "Downloaded a masked CSV export.",
  },
  SNAPSHOT_EXPORT: {
    label: "Snapshot export",
    category: "view",
    description: "Downloaded a full Captain-only Neon Postgres JSON snapshot.",
  },
  BACKUP_RUN: {
    label: "Backup run",
    category: "view",
    description: "Recorded a backup operation.",
  },
  OCR_EXTRACT: {
    label: "OCR extract",
    category: "view",
    description: "Ran AI OCR draft extraction on a scanned blotter sheet.",
  },
  CREATE_ENTRY: {
    label: "Create entry",
    category: "edit",
    description: "Encoded a new blotter record.",
  },
  ADD_UPDATE: {
    label: "Add update",
    category: "edit",
    description: "Appended a hearing note, addendum, or status update.",
  },
  ADD_SUPPLEMENTARY: {
    label: "Supplementary info",
    category: "edit",
    description: "Added follow-up information to an existing blotter without changing original details.",
  },
  CONFIRM_ADDRESS: {
    label: "Confirmed address",
    category: "edit",
    description: "Verified an unlisted street address and cleared the review flag.",
  },
  CORRECTION: {
    label: "Correction",
    category: "edit",
    description: "Captain approved and applied a reasoned field correction.",
  },
  CREATE_DRAFT: {
    label: "Create draft",
    category: "edit",
    description: "Saved an initial blotter draft awaiting complainant confirmation.",
  },
  CONFIRM_ENTRY: {
    label: "Confirm entry",
    category: "edit",
    description: "Recorded complainant confirmation result and registered official reference number.",
  },
  DISCARD_DRAFT: {
    label: "Discard draft",
    category: "critical",
    description: "Marked an unconfirmed draft as Discarded (retained in records).",
  },
  REQUEST_CORRECTION: {
    label: "Correction request",
    category: "edit",
    description: "Submitted a formal correction request for Captain review.",
  },
  REQUEST_VOID: {
    label: "Voiding request",
    category: "critical",
    description: "Submitted a formal voiding request for Captain review.",
  },
  REVIEW_REQUEST: {
    label: "Review request",
    category: "edit",
    description: "Captain approved or rejected a pending correction or voiding request.",
  },
  VERIFY_MATCH: {
    label: "Verify match",
    category: "view",
    description: "Recorded staff verification of a possible person/incident match.",
  },
  LOCK_ENTRY: {
    label: "Lock entry",
    category: "edit",
    description: "Finalized and locked a blotter narrative (append-only).",
  },
  TOGGLE_SETTING: {
    label: "Toggle setting",
    category: "edit",
    description: "Toggled an optional system module.",
  },
  SETTINGS_CHANGE: {
    label: "Settings change",
    category: "edit",
    description: "Modified system configuration.",
  },
  UPDATE_READINESS: {
    label: "Update readiness",
    category: "edit",
    description: "Updated Deployment Readiness checklist.",
  },
  THRESHOLD_CHANGE: {
    label: "Threshold change",
    category: "edit",
    description: "Updated zone incident threshold rule.",
  },
  USER_CREATED: {
    label: "User created",
    category: "edit",
    description: "Provisioned a new barangay staff account.",
  },
  USER_UPDATED: {
    label: "User updated",
    category: "edit",
    description: "Updated a staff member's role or status.",
  },
  VERIFY_ENTRY: {
    label: "Verify entry",
    category: "verify",
    description: "Verified an OCR-extracted record against the physical form.",
  },
  ADMIN_VOID: {
    label: "Admin void",
    category: "critical",
    description: "Captain voided a blotter record with documented reason.",
  },
  ACCESS_DENIED: {
    label: "Access denied",
    category: "critical",
    description: "Blocked an unauthorized route or action attempt.",
  },
  LOGIN_FAILED: {
    label: "Login failed",
    category: "critical",
    description: "Failed staff authentication attempt.",
  },
  USER_DEACTIVATED: {
    label: "User deactivated",
    category: "critical",
    description: "Deactivated a staff account.",
  },
};

export function getAuditActionMeta(action: AuditLogEntry["action"]): AuditActionMeta {
  const entry = AUDIT_ACTION_MAP[action];
  if (entry) {
    return {
      ...entry,
      ...CATEGORY_STYLE[entry.category],
    };
  }
  const fallbackLabel = action
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
  return {
    label: fallbackLabel,
    category: "auth",
    description: fallbackLabel,
    ...CATEGORY_STYLE.auth,
  };
}

/**
 * Formats an ISO timestamp string into separate readable date ("Dec 16, 2026")
 * and local time ("1:43 PM") in normal UI font.
 */
export function formatAuditTimestamp(iso: string): { date: string; time: string; full: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: iso.slice(0, 10), time: iso.slice(11, 19), full: iso };
  }
  const date = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const time = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return { date, time, full: `${date} · ${time}` };
}

export interface CollapsedAuditGroup {
  key: string;
  primary: AuditLogEntry;
  items: AuditLogEntry[];
}

/**
 * Collapses consecutive identical audit events (same actor, role, action, entity, details)
 * into a single expandable row while preserving every original event untouched.
 */
export function collapseConsecutiveLogs(logs: AuditLogEntry[]): CollapsedAuditGroup[] {
  const groups: CollapsedAuditGroup[] = [];
  for (const log of logs) {
    const prev = groups[groups.length - 1];
    if (
      prev &&
      prev.primary.actor === log.actor &&
      prev.primary.role === log.role &&
      prev.primary.action === log.action &&
      prev.primary.entityId === log.entityId &&
      prev.primary.details === log.details
    ) {
      prev.items.push(log);
    } else {
      groups.push({
        key: log.id,
        primary: log,
        items: [log],
      });
    }
  }
  return groups;
}
