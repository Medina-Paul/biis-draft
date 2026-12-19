"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  Clock,
  FilePlus2,
  History,
  Lock,
  MoreVertical,
  Printer,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { useBiis, ROLE_META } from "@/components/BiisProvider";
import { AccessRestricted } from "@/components/AccessRestricted";
import { useAuditOnPrint } from "@/components/useAuditOnPrint";
import {
  BlotterStatusPill,
  formatReadableDate,
  formatReadableTime,
  getResolvedByName,
} from "@/components/BlotterTablePrimitives";
import { STREET_OUTSIDE } from "@/lib/address";
import { CORRECTABLE_FIELDS, type CorrectableField } from "@/lib/corrections";
import { findPotentialMatches } from "@/lib/fuzzy-match";
import {
  ADJACENT_BARANGAYS,
  BARANGAY_INFO,
  COMPLAINT_CATEGORIES,
  MALAMIG_ZONES,
} from "@/lib/malamig-zones";
import {
  allowedStatusChanges,
  allowedUpdateTypes,
  can,
  canViewCase,
} from "@/lib/permissions";
import {
  maskEntryAddress,
  maskAge,
  maskContact,
} from "@/lib/privacy";
import { isInactiveCaseStatus, type CaseStatus, type CaseUpdate, type CorrectionRequestType } from "@/lib/types";

type SidebarTab = "timeline" | "supplementary" | "addendum" | "related";

interface MergedTimelineEvent {
  id: string;
  timestamp: string;
  kind: "update" | "status_history" | "correction";
  badge: string;
  badgeClass: string;
  title?: string;
  body: string;
  secondary?: string;
  actor: string;
}

const SECTION_TITLE_CLASS = "font-display text-base font-semibold text-brand-navy";
const FIELD_LABEL_CLASS =
  "block text-[11px] font-semibold uppercase tracking-wider text-brand-muted";
const FIELD_VALUE_CLASS = "text-[14px] font-medium text-brand-navy leading-snug";
const CARD_CLASS = "bg-white border border-brand-rule rounded-lg";

/**
 * Removes duplicated zone text from Place of Incident when other specific location
 * details are present (the full string is still preserved in the tooltip and print view).
 */
function deduplicatePlaceOfIncident(place: string, zone: string): string {
  const cleanPlace = (place ?? "").trim();
  const cleanZone = (zone ?? "").trim();
  if (!cleanPlace) return "—";
  if (!cleanZone) return cleanPlace;

  const segments = cleanPlace
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length <= 1) return cleanPlace;

  const zoneLower = cleanZone.toLowerCase();
  const filtered = segments.filter((seg) => {
    const segLower = seg.toLowerCase();
    if (segLower === zoneLower) return false;
    if (/^(brgy\.?|barangay)\s+malamig$/i.test(seg)) return false;
    if (/^(city\s+of\s+)?mandaluyong(\s+city)?$/i.test(seg)) return false;
    return true;
  });

  return filtered.length > 0 ? filtered.join(", ") : cleanPlace;
}

function formatTimelineTimestamp(ts: string): string {
  if (!ts) return "";
  const datePart = ts.slice(0, 10);
  const timeMatch = /T(\d{2}:\d{2})/.exec(ts);
  const formattedDate = formatReadableDate(datePart);
  if (timeMatch) {
    return `${formattedDate} · ${formatReadableTime(timeMatch[1])}`;
  }
  return formattedDate;
}

export default function BlotterDetailPage() {
  const params = useParams<{ id: string }>();
  const {
    entries,
    activeRole,
    lockEntry,
    addCaseUpdate,
    addSupplementaryInfo,
    confirmDraftEntry,
    updateDraftEntry,
    submitCorrectionRequest,
    reviewCorrectionRequest,
    confirmAddress,
    voidEntry,
    verifyEntry,
    correctEntry,
    recordAudit,
  } = useBiis();

  const entry = useMemo(
    () => entries.find((e) => e.id === params.id),
    [entries, params.id]
  );

  const [updateType, setUpdateType] =
    useState<Exclude<CaseUpdate["updateType"], "admin_void" | "supplementary_info"> | null>(null);
  const [newStatus, setNewStatus] = useState<CaseStatus | "">("");
  const [notes, setNotes] = useState("");
  const [suppNotes, setSuppNotes] = useState("");
  const [suppSaving, setSuppSaving] = useState(false);
  const [suppError, setSuppError] = useState<string | null>(null);
  const [suppSaved, setSuppSaved] = useState(false);
  const [suppHighlighted, setSuppHighlighted] = useState(false);
  const [confirmingAddress, setConfirmingAddress] = useState(false);
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [showPrintMaskModal, setShowPrintMaskModal] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  // Sensitive fields stay masked until revealed for this record (logged to audit trail).
  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  const [verifyChecked, setVerifyChecked] = useState(false);
  const [referralTarget, setReferralTarget] = useState<string>("Lupon");
  const [cfaIssuedRemark, setCfaIssuedRemark] = useState(false);
  const [corrField, setCorrField] = useState<CorrectableField>("natureOfComplaint");
  const [corrValue, setCorrValue] = useState("");
  const [corrReason, setCorrReason] = useState("");
  const [corrError, setCorrError] = useState<string | null>(null);
  const [reqType, setReqType] = useState<CorrectionRequestType>("Correction");
  const [reqSaving, setReqSaving] = useState(false);
  const [reqSavedMsg, setReqSavedMsg] = useState<string | null>(null);
  const [showDraftEdit, setShowDraftEdit] = useState(false);
  const [draftStatement, setDraftStatement] = useState("");
  const [draftPlace, setDraftPlace] = useState("");
  const [confirmNote, setConfirmNote] = useState("");
  const [confirmBusy, setConfirmBusy] = useState(false);

  // UI state for menus, sidebar tabs, and Captain tools accordion
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showMobileActions, setShowMobileActions] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>("timeline");
  const [captainToolsOpen, setCaptainToolsOpen] = useState(false);

  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileActionsRef = useRef<HTMLDivElement | null>(null);
  const relatedSectionRef = useRef<HTMLDivElement | null>(null);
  const suppSectionRef = useRef<HTMLElement | null>(null);
  const suppTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const updateNotesRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("tab") === "supplementary") {
      setActiveTab("supplementary");
      setSuppHighlighted(true);
      window.setTimeout(() => {
        suppSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        suppTextareaRef.current?.focus();
      }, 150);
    }
  }, [params.id]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setShowMoreMenu(false);
      }
      if (mobileActionsRef.current && !mobileActionsRef.current.contains(event.target as Node)) {
        setShowMobileActions(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowMoreMenu(false);
        setShowMobileActions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Audit entry whenever this record is printed (button or Ctrl+P).
  useAuditOnPrint(
    entry ? entry.entryNo : params.id,
    entry ? `Printed official Barangay Malamig blotter extract (${entry.logbookRef}).` : "",
    Boolean(entry) &&
      canViewCase(
        activeRole,
        entry?.status ?? "Pending",
        entry?.referredTo,
        entry?.triageTrack
      )
  );

  const relatedMatches = useMemo(() => {
    if (!entry || entry.isUnidentified) return [];
    return findPotentialMatches(
      entry.respondentName,
      entries.filter(
        (e) =>
          e.id !== entry.id &&
          e.status !== "Voided" &&
          e.status !== "Discarded" &&
          canViewCase(activeRole, e.status, e.referredTo, e.triageTrack)
      ),
      0.45
    );
  }, [entry, entries, activeRole]);

  const mergedTimeline = useMemo<MergedTimelineEvent[]>(() => {
    if (!entry) return [];
    const items: MergedTimelineEvent[] = [];

    for (const u of entry.updates) {
      const label =
        u.updateType === "supplementary_info"
          ? "Supplementary Info"
          : u.updateType === "lupon_hearing"
          ? "Lupon Hearing"
          : u.updateType === "status_change"
          ? "Status Update"
          : u.updateType === "endorsement"
          ? "Endorsement"
          : u.updateType === "admin_void"
          ? "Admin Void"
          : "Follow-Up Note";
      const badgeClass =
        u.updateType === "supplementary_info"
          ? "bg-emerald-50 text-emerald-700"
          : u.updateType === "admin_void"
          ? "bg-rose-50 text-rose-700"
          : u.updateType === "endorsement"
          ? "bg-amber-50 text-amber-800"
          : "bg-blue-50 text-blue-700";

      items.push({
        id: `upd-${u.id}`,
        timestamp: u.timestamp,
        kind: "update",
        badge: label,
        badgeClass,
        body: u.notes,
        actor: u.author,
      });
    }

    for (const h of entry.statusHistory ?? []) {
      const kindLabel =
        h.kind === "status"
          ? "Status Change"
          : h.kind === "track"
          ? "Handled By"
          : "Referral";
      items.push({
        id: `hist-${h.id}`,
        timestamp: h.timestamp,
        kind: "status_history",
        badge: kindLabel,
        badgeClass: "bg-indigo-50 text-indigo-700",
        title: `${h.from} → ${h.to}${h.referredTo ? ` (${h.referredTo})` : ""}`,
        body: `Reason: ${h.reason}`,
        actor: `${h.actor} (${ROLE_META[h.role].short})`,
      });
    }

    for (const c of entry.corrections ?? []) {
      items.push({
        id: `corr-${c.id}`,
        timestamp: c.timestamp,
        kind: "correction",
        badge: "Correction",
        badgeClass: "bg-amber-50 text-amber-800",
        title: c.fieldLabel,
        body: `${c.previousValue} → ${c.newValue}`,
        secondary: `Reason: ${c.reason}`,
        actor: `${c.actor} (${ROLE_META[c.role].short})`,
      });
    }

    return items.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [entry]);

  if (entry && !canViewCase(activeRole, entry.status, entry.referredTo, entry.triageTrack)) {
    return (
      <AccessRestricted
        attempted={`record ${entry.entryNo}`}
        note="This case is outside the statuses your role handles."
      />
    );
  }

  if (!entry) {
    return (
      <div className={`${CARD_CLASS} p-10 text-center space-y-4`}>
        <p className="tabular-nums text-xs uppercase text-brand-muted">404 · Record Not Found</p>
        <h1 className="font-display text-xl font-bold text-brand-navy">
          Blotter record could not be located.
        </h1>
        <Link
          href="/blotter"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-brand-navy text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Records
        </Link>
      </div>
    );
  }

  const revealed = revealedFor === entry.id;
  const canReveal = can(activeRole, "reveal");
  const canVerify = can(activeRole, "verify");
  const canLock = !entry.isLocked && !isInactiveCaseStatus(entry.status) && can(activeRole, "lock");
  const canVoid = can(activeRole, "void") && !isInactiveCaseStatus(entry.status);
  const canAddUpdate = !isInactiveCaseStatus(entry.status) && can(activeRole, "update_status");
  const canAddSupplementary =
    entry.status === "Pending" && can(activeRole, "supplementary_info");
  const canRequestCorrection =
    !isInactiveCaseStatus(entry.status) && can(activeRole, "request_correction");
  const canCorrect = can(activeRole, "correct") && !isInactiveCaseStatus(entry.status);
  const allSupplementaryItems = [
    ...(entry.supplementaryInfo ?? []),
    ...entry.updates
      .filter((u) => u.updateType === "supplementary_info")
      .map((u) => ({
        id: u.id,
        entryId: entry.id,
        content: u.notes,
        addedBy: u.author,
        addedByRole: u.authorRole,
        dateAdded: u.timestamp,
      })),
  ];
  const pendingEntryRequests = (entry.correctionRequests ?? []).filter(
    (r) => r.requestStatus === "Pending"
  );
  const statusOptions = allowedStatusChanges(activeRole);
  const updateTypeOptions = allowedUpdateTypes(activeRole);
  const effectiveUpdateType: Exclude<CaseUpdate["updateType"], "admin_void" | "supplementary_info"> =
    updateType && updateTypeOptions.includes(updateType)
      ? updateType
      : updateTypeOptions[0] ?? "status_change";

  const triggerLuponAction = (presetStatus: CaseStatus | "", markCfa = false) => {
    setUpdateType("lupon_hearing");
    setNewStatus(presetStatus);
    setCfaIssuedRemark(markCfa);
    if (markCfa && !notes.toLowerCase().includes("cfa issued")) {
      setNotes((prev) => (prev.trim() ? `CFA issued — ${prev}` : "CFA issued — "));
    }
    setActiveTab("addendum");
    window.setTimeout(() => {
      updateNotesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      updateNotesRef.current?.focus();
    }, 80);
  };

  const flaggedAddressParts: string[] = [];
  if (entry.complainantAddressParts?.streetOther) flaggedAddressParts.push("Complainant");
  if (entry.respondentAddressParts?.streetOther) flaggedAddressParts.push("Respondent");
  if (entry.placeOfIncidentParts?.streetOther) flaggedAddressParts.push("Incident Place");
  const flaggedAddressLabel =
    flaggedAddressParts.length > 0
      ? `Address needs review (${flaggedAddressParts.join(" & ")})`
      : "Address needs review";

  const supplementaryUpdates = entry.updates.filter(
    (u) => u.updateType === "supplementary_info"
  );

  const UPDATE_TYPE_LABELS: Record<CaseUpdate["updateType"], string> = {
    supplementary_info: "Supplementary Info (Follow-Up Detail)",
    lupon_hearing: "Lupon Hearing / Mediation Note",
    status_change: "Status Update",
    endorsement: "PNP / External Endorsement Note",
    addendum: "Follow-Up Note",
    admin_void: "Admin Void",
  };

  const handleReveal = () => {
    setRevealedFor(entry.id);
    recordAudit(
      "VIEW_SENSITIVE",
      entry.entryNo,
      "Revealed masked contact numbers, addresses, and age."
    );
  };

  const handleVerify = () => {
    if (!verifyChecked) return;
    verifyEntry(entry.id);
    setVerifyChecked(false);
  };

  // The PRINT_EXTRACT audit entry is written by useAuditOnPrint when printing starts.
  const handlePrint = () => {
    setShowMobileActions(false);
    if (!revealed && canReveal) {
      setShowPrintMaskModal(true);
      return;
    }
    window.print();
  };

  const handleRevealAndPrint = () => {
    handleReveal();
    setShowPrintMaskModal(false);
    window.setTimeout(() => {
      window.print();
    }, 120);
  };

  const handlePrintMasked = () => {
    setShowPrintMaskModal(false);
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  const handleAddUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!notes.trim()) return;
    const chosenStatus = newStatus ? (newStatus as CaseStatus) : undefined;
    const referredTo = chosenStatus === "Referred" ? referralTarget : undefined;
    const trimmedNotes = notes.trim();
    const finalNotes =
      chosenStatus === "Resolved" &&
      cfaIssuedRemark &&
      !trimmedNotes.toLowerCase().includes("cfa issued")
        ? `CFA issued — ${trimmedNotes}`
        : trimmedNotes;
    addCaseUpdate(entry.id, {
      updateType: effectiveUpdateType,
      notes: finalNotes,
      newStatus: chosenStatus,
      referredTo,
    });
    setNotes("");
    setNewStatus("");
    setCfaIssuedRemark(false);
    setActiveTab("timeline");
  };

  const handleAddSupplementary = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuppError(null);
    setSuppSaved(false);
    if (!suppNotes.trim()) {
      setSuppError("Enter the additional information before saving.");
      return;
    }
    setSuppSaving(true);
    const result = await addSupplementaryInfo(entry.id, suppNotes.trim());
    setSuppSaving(false);
    if (!result.ok) {
      setSuppError(result.error || "Could not save supplementary info. Please try again.");
      return;
    }
    setSuppNotes("");
    setSuppSaved(true);
    setSuppHighlighted(false);
  };

  const handleConfirmAddress = async () => {
    setConfirmingAddress(true);
    await confirmAddress(entry.id);
    setConfirmingAddress(false);
  };

  // Captain-only correction of a locked entry. The previous value stays in the history.
  const correctionOptions: readonly string[] | null =
    corrField === "natureOfComplaint"
      ? COMPLAINT_CATEGORIES
      : corrField === "locationZone"
      ? MALAMIG_ZONES.filter((z) =>
          entry.withinJurisdiction ? z.type !== "outside" : z.type === "outside"
        ).map((z) => z.name)
      : null;

  const handleCorrect = async (e: React.FormEvent) => {
    e.preventDefault();
    setCorrError(null);
    if (!corrValue.trim()) {
      setCorrError("Enter the corrected value.");
      return;
    }
    if (!corrReason.trim()) {
      setCorrError("A written reason is required for every correction.");
      return;
    }
    const applied = await correctEntry(entry.id, corrField, corrValue, corrReason);
    if (!applied) {
      setCorrError("Correction not applied. The value is unchanged or not allowed.");
      return;
    }
    setCorrValue("");
    setCorrReason("");
  };

  const handleConfirmVoid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidReason.trim()) return;
    voidEntry(entry.id, voidReason);
    setVoidReason("");
    setShowVoidModal(false);
  };

  const handleJumpToRelated = () => {
    setActiveTab("related");
    if (relatedSectionRef.current) {
      relatedSectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Residency label for Complainant (aligns structurally with Respondent card)
  const complainantIsOutside = entry.complainantAddressParts?.street === STREET_OUTSIDE;
  const complainantResidencyLabel = complainantIsOutside
    ? "Non-Resident Complainant"
    : "Barangay Malamig Resident";

  const respondentResidencyLabel = entry.isUnidentified
    ? "Unknown Person"
    : entry.respondentIsResident
    ? "Barangay Malamig Resident"
    : "Non-Resident (Outside Venue)";

  const respondentResidencyTone = entry.isUnidentified
    ? "bg-slate-100 text-slate-700"
    : entry.respondentIsResident
    ? "bg-blue-50 text-blue-700"
    : "bg-rose-50 text-rose-700";

  const deduplicatedPlace = deduplicatePlaceOfIncident(
    entry.placeOfIncident,
    entry.locationZone
  );

  // Reusable sidebar panels (tabbed on desktop lg+, stacked in exact order on tablet/mobile)
  const timelinePanel = (
    <div className="space-y-4">
      {(entry.statusHistory?.length ?? 0) === 0 && (
        <p className="text-xs text-brand-muted bg-slate-50 border border-brand-rule/80 rounded-md px-3 py-2">
          No status or referral changes recorded since encoding. Current status:{" "}
          <strong className="text-brand-navy">{entry.status}</strong>.
        </p>
      )}

      {mergedTimeline.length === 0 ? (
        <p className="text-xs text-brand-muted py-4 text-center">
          No timeline events recorded yet.
        </p>
      ) : (
        <ol className="space-y-4">
          {mergedTimeline.map((item) => (
            <li
              key={item.id}
              className="pl-3.5 border-l-2 border-brand-royal/40 space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${item.badgeClass}`}
                >
                  {item.badge}
                </span>
                <span className="text-[11px] text-brand-muted tabular-nums">
                  {formatTimelineTimestamp(item.timestamp)}
                </span>
              </div>
              {item.title && (
                <p className="text-xs font-semibold text-brand-navy">{item.title}</p>
              )}
              <p className="text-xs text-brand-navy/90 leading-relaxed break-words">
                {item.body}
              </p>
              {item.secondary && (
                <p className="text-xs text-brand-muted break-words">{item.secondary}</p>
              )}
              <p className="text-[11px] text-brand-muted">By {item.actor}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );

  const addendumPanel = canAddUpdate ? (
    <form onSubmit={handleAddUpdate} className="space-y-4">
      <div className="space-y-3">
        <div>
          <label className={`${FIELD_LABEL_CLASS} mb-1.5`}>Update Type</label>
          <select
            value={effectiveUpdateType}
            onChange={(e) =>
              setUpdateType(
                e.target.value as Exclude<
                  CaseUpdate["updateType"],
                  "admin_void" | "supplementary_info"
                >
              )
            }
            className="w-full h-9 px-2.5 rounded-md bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
          >
            {updateTypeOptions.map((t) => (
              <option key={t} value={t}>
                {UPDATE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={`${FIELD_LABEL_CLASS} mb-1.5`}>
            Update Case Status (Optional)
          </label>
          <select
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value as CaseStatus | "")}
            className="w-full h-9 px-2.5 rounded-md bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
          >
            <option value="">Keep Current ({entry.status})</option>
            {statusOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {newStatus === "Referred" && (
          <div>
            <label htmlFor="referral-target" className={`${FIELD_LABEL_CLASS} mb-1.5`}>
              Referred to
            </label>
            <select
              id="referral-target"
              value={referralTarget}
              onChange={(e) => setReferralTarget(e.target.value)}
              className="w-full h-9 px-2.5 rounded-md bg-white border border-brand-rule text-xs font-medium text-brand-navy focus:outline-none focus:border-brand-royal"
            >
              <option value="Lupon">Lupon</option>
              <option value="Police">Police (PNP Mandaluyong)</option>
              {ADJACENT_BARANGAYS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        )}

        {newStatus === "Resolved" && (
          <label className="flex items-center gap-2 text-xs text-brand-navy font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              checked={cfaIssuedRemark}
              onChange={(e) => setCfaIssuedRemark(e.target.checked)}
              className="rounded border-brand-rule"
            />
            <span>Mark remark as &ldquo;CFA issued&rdquo; (Certificate to File Action)</span>
          </label>
        )}

        <div>
          <label className={`${FIELD_LABEL_CLASS} mb-1.5`}>
            Notes / Resolution Details
          </label>
          <textarea
            ref={updateNotesRef}
            required
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              activeRole === "lupon"
                ? "Record mediation hearing date, attendance, agreement, or reason for CFA..."
                : "Record hearing outcome, patrol dispatch note, or follow-up update..."
            }
            className="w-full p-2.5 rounded-md bg-white border border-brand-rule text-xs text-brand-navy leading-relaxed focus:outline-none focus:border-brand-royal"
          />
        </div>
      </div>

      <button
        type="submit"
        className="w-full h-9 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
      >
        <CheckCircle2 className="w-3.5 h-3.5" />
        {activeRole === "lupon" ? "Save Hearing Note" : "Save Update"}
      </button>
    </form>
  ) : (
    <p className="text-xs text-brand-muted">
      Updates cannot be added to this record under your current role or case status.
    </p>
  );

  const relatedPanel = (
    <div className="space-y-3">
      {relatedMatches.length === 0 ? (
        <p className="text-xs text-brand-muted py-4 text-center">
          No other prior blotter records matched this respondent.
        </p>
      ) : (
        <>
          <p className="text-xs text-brand-muted">
            {relatedMatches.length} other blotter{" "}
            {relatedMatches.length === 1 ? "entry" : "entries"} matched respondent{" "}
            <strong className="text-brand-navy">{entry.respondentName}</strong>:
          </p>
          <div className="divide-y divide-brand-rule">
            {relatedMatches.map(({ entry: other }) => (
              <Link
                key={other.id}
                href={`/blotter/${other.id}`}
                className="py-3 flex items-center justify-between gap-2.5 hover:bg-brand-gray/50 px-2 -mx-2 rounded-md transition-colors group"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="tabular-nums text-xs font-bold text-brand-navy group-hover:text-brand-royal">
                      {other.entryNo}
                    </p>
                    <ArrowRight className="w-3 h-3 text-brand-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <p className="text-xs text-brand-muted truncate mt-0.5">
                    {formatReadableDate(other.dateFiled)} · {other.natureOfComplaint}
                  </p>
                </div>
                <BlotterStatusPill entry={other} />
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setCorrError(null);
    setReqSavedMsg(null);
    if (!corrReason.trim()) {
      setCorrError("Enter a written reason for this request.");
      return;
    }
    if (reqType === "Correction" && !corrValue.trim()) {
      setCorrError("Enter the proposed replacement value.");
      return;
    }
    setReqSaving(true);
    const res = await submitCorrectionRequest(entry.id, {
      requestType: reqType,
      field: reqType === "Correction" ? corrField : undefined,
      proposedValue: reqType === "Correction" ? corrValue.trim() : undefined,
      reason: corrReason.trim(),
    });
    setReqSaving(false);
    if (!res.ok) {
      setCorrError(res.error || "Could not submit request.");
      return;
    }
    setCorrValue("");
    setCorrReason("");
    setReqSavedMsg(`${reqType} request submitted for Barangay Captain approval.`);
  };

  const handleDraftAction = async (result: "Confirmed" | "For Correction" | "Discarded") => {
    setConfirmBusy(true);
    const res = await confirmDraftEntry(entry.id, {
      result,
      confirmedBy: entry.complainantName,
      notes: confirmNote.trim() || undefined,
    });
    setConfirmBusy(false);
    if (res.ok && result === "For Correction") {
      setDraftStatement(entry.statementOfComplaint);
      setDraftPlace(entry.placeOfIncident);
      setShowDraftEdit(true);
    }
    setConfirmNote("");
  };

  const handleSaveDraftEdits = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmBusy(true);
    await updateDraftEntry(entry.id, {
      placeOfIncident: draftPlace,
      statementOfComplaint: draftStatement,
    });
    setConfirmBusy(false);
    setShowDraftEdit(false);
  };

  const supplementaryTabPanel = (
    <div className="space-y-4">
      <p className="text-xs text-brand-muted leading-relaxed">
        Supplementary information is added to <strong>Pending</strong> records without changing the
        original statement or creating a new reference number.
      </p>

      {allSupplementaryItems.length === 0 ? (
        <p className="text-xs text-brand-muted py-4 text-center border border-dashed border-brand-rule rounded-md">
          No supplementary information added yet.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {allSupplementaryItems.map((item) => (
            <li
              key={item.id}
              className="p-3 rounded-md bg-emerald-50/40 border border-emerald-200/80 space-y-1"
            >
              <p className="text-xs text-brand-navy whitespace-pre-wrap leading-relaxed">
                {item.content}
              </p>
              <p className="text-[11px] text-brand-muted">
                Added by <strong className="text-brand-navy">{item.addedBy}</strong> ·{" "}
                {formatTimelineTimestamp(item.dateAdded)}
              </p>
            </li>
          ))}
        </ul>
      )}

      {canAddSupplementary ? (
        <form onSubmit={handleAddSupplementary} className="space-y-2.5 pt-2 border-t border-brand-rule">
          <label className={FIELD_LABEL_CLASS}>Add Supplementary Information</label>
          <textarea
            ref={suppTextareaRef}
            rows={3}
            value={suppNotes}
            onChange={(e) => setSuppNotes(e.target.value)}
            placeholder="Enter verified follow-up details for this Pending record..."
            className="w-full p-2.5 rounded-md bg-white border border-brand-rule text-xs text-brand-navy focus:outline-none focus:border-brand-royal"
          />
          {suppError && <p className="text-xs text-rose-700 font-medium">{suppError}</p>}
          {suppSaved && (
            <p className="text-xs text-emerald-700 font-medium">
              Supplementary information saved and audit-logged.
            </p>
          )}
          <button
            type="submit"
            disabled={suppSaving}
            className="w-full h-9 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {suppSaving ? "Saving..." : "Add Supplementary Info"}
          </button>
        </form>
      ) : (
        <p className="text-[11px] text-brand-muted italic">
          Supplementary information can only be added by authorized staff while the record status is{" "}
          <strong>Pending</strong>.
        </p>
      )}
    </div>
  );

  const captainToolsSection = canRequestCorrection && (
    <div className={`${CARD_CLASS} overflow-hidden`}>
      <button
        type="button"
        onClick={() => setCaptainToolsOpen((o) => !o)}
        aria-expanded={captainToolsOpen}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-brand-gray/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="w-4 h-4 text-brand-royal shrink-0" />
          <div>
            <span className="block text-xs font-semibold text-brand-navy">
              Request Correction or Voiding
            </span>
            <span className="block text-[11px] text-brand-muted">
              Saved records are never edited directly — Captain approval required
            </span>
          </div>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-brand-muted shrink-0 transition-transform ${
            captainToolsOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {captainToolsOpen && (
        <form
          onSubmit={handleSubmitRequest}
          className="px-5 pb-5 pt-3 border-t border-brand-rule space-y-3"
        >
          <div>
            <label className={`${FIELD_LABEL_CLASS} mb-1`}>Request Type</label>
            <select
              value={reqType}
              onChange={(e) => setReqType(e.target.value as CorrectionRequestType)}
              className="w-full h-9 px-2.5 rounded-md bg-white border border-brand-rule text-xs font-medium text-brand-navy"
            >
              <option value="Correction">Correction Request</option>
              <option value="Voiding">Voiding Request</option>
            </select>
          </div>

          {reqType === "Correction" && (
            <>
              <div>
                <label className={`${FIELD_LABEL_CLASS} mb-1`}>Field to Correct</label>
                <select
                  value={corrField}
                  onChange={(e) => {
                    setCorrField(e.target.value as CorrectableField);
                    setCorrValue("");
                  }}
                  className="w-full h-9 px-2.5 rounded-md bg-white border border-brand-rule text-xs font-medium text-brand-navy"
                >
                  {(Object.keys(CORRECTABLE_FIELDS) as CorrectableField[]).map((k) => (
                    <option key={k} value={k}>
                      {CORRECTABLE_FIELDS[k]}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-brand-muted mt-1">
                  Current value:{" "}
                  <strong className="text-brand-navy">{String(entry[corrField])}</strong>
                </p>
              </div>
              <div>
                <label className={`${FIELD_LABEL_CLASS} mb-1`}>Proposed Value</label>
                {correctionOptions ? (
                  <select
                    value={corrValue}
                    onChange={(e) => setCorrValue(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md bg-white border border-brand-rule text-xs font-medium text-brand-navy"
                  >
                    <option value="" disabled>
                      Select from the list...
                    </option>
                    {correctionOptions.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <textarea
                    rows={corrField === "statementOfComplaint" ? 4 : 2}
                    value={corrValue}
                    onChange={(e) => setCorrValue(e.target.value)}
                    placeholder="Enter the corrected value..."
                    className="w-full p-2.5 rounded-md bg-white border border-brand-rule text-xs text-brand-navy leading-relaxed"
                  />
                )}
              </div>
            </>
          )}

          <div>
            <label className={`${FIELD_LABEL_CLASS} mb-1`}>Written Reason</label>
            <textarea
              required
              rows={2}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Explain why this correction or voiding is needed..."
              className="w-full p-2.5 rounded-md bg-white border border-brand-rule text-xs text-brand-navy"
            />
          </div>

          {corrError && <p className="text-xs text-rose-700 font-medium">{corrError}</p>}
          {reqSavedMsg && <p className="text-xs text-emerald-700 font-medium">{reqSavedMsg}</p>}

          <button
            type="submit"
            disabled={reqSaving}
            className="w-full h-9 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {reqSaving ? "Submitting..." : `Submit ${reqType} Request`}
          </button>
        </form>
      )}
    </div>
  );

  // Ensure activeTab is valid when Add Update isn't allowed for current role/status
  const effectiveTab: SidebarTab =
    activeTab === "addendum" && !canAddUpdate ? "timeline" : activeTab;

  return (
    <div className="w-full space-y-6">
      {/* 1. Page Header & Actions (Hidden on Print) */}
      <header className="space-y-3 no-print">
        <Link
          href="/blotter"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-muted hover:text-brand-navy transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Records
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {/* Clean Title Block */}
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-brand-navy tabular-nums">
                {entry.entryNo}
              </h1>
              <BlotterStatusPill entry={entry} />
            </div>
            <p className="text-xs text-brand-muted">
              {entry.logbookRef} · Filed {formatReadableDate(entry.dateFiled)}
            </p>
          </div>

          {/* Desktop Action Hierarchy: Secondary Outlined + Primary Navy + Three-Dot More Menu */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            {canLock && (
              <button
                type="button"
                onClick={() => lockEntry(entry.id)}
                className="h-9 px-3.5 rounded-md bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                Finalize &amp; Lock Narrative
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="h-9 px-4 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Official Extract
            </button>

            {canVoid && (
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowMoreMenu((v) => !v)}
                  aria-label="More actions"
                  aria-expanded={showMoreMenu}
                  aria-haspopup="menu"
                  className="h-9 w-9 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-brand-muted hover:text-brand-navy inline-flex items-center justify-center transition-colors"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {showMoreMenu && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-52 bg-white border border-brand-rule rounded-lg shadow-lg py-1 z-30"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowMoreMenu(false);
                        setShowVoidModal(true);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-2 transition-colors"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Admin Void Record
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tablet & Mobile Collapsed "Actions" Menu */}
          <div className="lg:hidden relative self-start sm:self-auto" ref={mobileActionsRef}>
            <button
              type="button"
              onClick={() => setShowMobileActions((v) => !v)}
              aria-expanded={showMobileActions}
              aria-haspopup="menu"
              className="h-9 px-3.5 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Actions</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showMobileActions ? "rotate-180" : ""
                }`}
              />
            </button>

            {showMobileActions && (
              <div
                role="menu"
                className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-56 bg-white border border-brand-rule rounded-lg shadow-lg py-1 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={handlePrint}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-brand-navy hover:bg-brand-gray inline-flex items-center gap-2"
                >
                  <Printer className="w-3.5 h-3.5 text-brand-royal" />
                  Print Official Extract
                </button>

                {canLock && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMobileActions(false);
                      lockEntry(entry.id);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-brand-navy hover:bg-brand-gray inline-flex items-center gap-2"
                  >
                    <Lock className="w-3.5 h-3.5 text-brand-muted" />
                    Finalize &amp; Lock Narrative
                  </button>
                )}

                {canVoid && (
                  <>
                    <div className="my-1 border-t border-brand-rule" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowMobileActions(false);
                        setShowVoidModal(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-2"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Admin Void Record
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Two-Column Layout (~65% Main / ~35% Sticky Sidebar) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Column (~65% -> 8/12 cols) */}
        <article className="lg:col-span-8 space-y-6 print-sheet min-w-0">
          {/* 2. Case Header Card + 3. Privacy / Masking Bar */}
          <section className={`${CARD_CLASS} overflow-hidden`}>
            {/* Simplified Dark Navy Official Header */}
            <div className="bg-brand-navy text-white px-5 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.16em] text-brand-gold font-semibold">
                  Republic of the Philippines · {BARANGAY_INFO.city}
                </p>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white mt-0.5">
                  {BARANGAY_INFO.name} — Blotter Form
                </h2>
                <p className="text-xs text-white/75 mt-1">
                  {BARANGAY_INFO.address} · Tel: {BARANGAY_INFO.phones.join(" / ")}
                </p>
              </div>
              <div className="text-left sm:text-right shrink-0 space-y-0.5">
                <div className="text-sm font-bold text-white tabular-nums">{entry.entryNo}</div>
                <div className="text-xs text-brand-gold">{entry.logbookRef}</div>
                <div className="text-xs text-white/75">
                  Filed {formatReadableDate(entry.dateFiled)}
                </div>
              </div>
            </div>

            {/* Soft-Tint Status & Metadata Strip */}
            <div className="px-5 sm:px-6 py-3.5 bg-white flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <BlotterStatusPill entry={entry} />

                {entry.verificationStatus === "Verified" && (
                  <span
                    title="Verified against physical blotter form"
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold leading-tight"
                  >
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    Verified
                  </span>
                )}

                {entry.status === "Resolved" ? (
                  <span
                    title={`Case resolved by ${getResolvedByName(entry) ?? entry.encodedBy}`}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-semibold leading-tight"
                  >
                    Resolved by: {getResolvedByName(entry) ?? entry.encodedBy}
                  </span>
                ) : entry.status === "Withdrawn" ? (
                  <span
                    title={`Marked withdrawn by ${getResolvedByName(entry) ?? entry.encodedBy}`}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold leading-tight"
                  >
                    Handled by: {getResolvedByName(entry) ?? entry.encodedBy}
                  </span>
                ) : entry.status === "Referred" ? (
                  <span
                    title={
                      (entry.referredTo || entry.triageTrack) === "Lupon"
                        ? "Referred to Lupon Tagapamayapa (barangay mediation committee)"
                        : `Referred to: ${entry.referredTo || entry.triageTrack}`
                    }
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold leading-tight"
                  >
                    Referred to: {entry.referredTo || entry.triageTrack}
                  </span>
                ) : entry.encodedBy ? (
                  <span
                    title={`Recorded by ${entry.encodedBy}`}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold leading-tight"
                  >
                    Recorded by: {entry.encodedBy}
                  </span>
                ) : null}

                {entry.addressNeedsReview && canVerify && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      title='One or more addresses on this record use an unlisted street ("Other") and require staff review.'
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] font-semibold leading-tight"
                    >
                      <AlertTriangle className="w-3 h-3 text-amber-600" aria-hidden="true" />
                      {flaggedAddressLabel}
                    </span>
                    {entry.status !== "Voided" && (
                      <button
                        type="button"
                        disabled={confirmingAddress}
                        onClick={handleConfirmAddress}
                        className="no-print inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white hover:bg-emerald-50 border border-emerald-600/40 text-emerald-700 text-[11px] font-semibold leading-tight transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        {confirmingAddress ? "Confirming..." : "Confirm Address"}
                      </button>
                    )}
                  </span>
                )}

                {(entry.corrections?.length ?? 0) > 0 && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold leading-tight">
                    Corrected ({entry.corrections?.length})
                  </span>
                )}

                {!entry.withinJurisdiction && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[11px] font-semibold leading-tight">
                    Referred: {entry.referredTo ?? "External Barangay"}
                  </span>
                )}
              </div>

              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                {entry.isLocked ? (
                  <>
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    Locked Record
                  </>
                ) : (
                  "Unlocked"
                )}
              </span>
            </div>

            {/* 3. Privacy / Masking Info Bar (Hidden on Print) */}
            <div className="no-print px-5 sm:px-6 py-3.5 bg-slate-50 border-t border-brand-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Lock
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    revealed ? "text-amber-700" : "text-brand-muted"
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p
                    className={`text-xs font-semibold ${
                      revealed ? "text-amber-800" : "text-brand-navy"
                    }`}
                  >
                    {revealed
                      ? "Sensitive details are temporarily revealed"
                      : "Sensitive details are masked"}
                  </p>
                  <p className="text-[11px] text-brand-muted">
                    Every reveal is recorded in the audit log.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canReveal && !revealed && (
                  <button
                    type="button"
                    onClick={handleReveal}
                    className="h-8 px-3 rounded-md bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Reveal (Logged)
                  </button>
                )}

                {revealed && (
                  <button
                    type="button"
                    onClick={() => setRevealedFor(null)}
                    className="h-8 px-3 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-brand-muted hover:text-brand-navy text-xs font-semibold transition-colors"
                  >
                    Re-mask
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 3a. Group 4: Draft Complainant Confirmation Banner */}
          {entry.status === "Draft" && can(activeRole, "encode") && (
            <section className={`no-print ${CARD_CLASS} p-5 space-y-3 bg-amber-50/60 border-amber-300`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-brand-navy">
                    Draft Record — Awaiting Complainant Confirmation
                  </p>
                  <p className="text-xs text-brand-muted mt-0.5">
                    Review all details with <strong>{entry.complainantName}</strong>. An official
                    reference number will only be assigned once Confirmed.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={confirmBusy}
                    onClick={() => handleDraftAction("Confirmed")}
                    className="h-8 px-3.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Confirmed — Assign Ref #
                  </button>
                  <button
                    type="button"
                    disabled={confirmBusy}
                    onClick={() => handleDraftAction("For Correction")}
                    className="h-8 px-3 rounded-md bg-white hover:bg-amber-50 border border-amber-400 text-amber-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    For Correction
                  </button>
                  <button
                    type="button"
                    disabled={confirmBusy}
                    onClick={() => handleDraftAction("Discarded")}
                    className="h-8 px-3 rounded-md bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Discard Draft
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={confirmNote}
                onChange={(e) => setConfirmNote(e.target.value)}
                placeholder="Optional confirmation / correction / discard note..."
                className="w-full h-8 px-2.5 rounded-md bg-white border border-amber-200 text-xs text-brand-navy"
              />

              {showDraftEdit && (
                <form
                  onSubmit={handleSaveDraftEdits}
                  className="p-3.5 rounded-md bg-white border border-brand-rule space-y-2.5"
                >
                  <p className="text-xs font-bold text-brand-navy">Edit Draft Before Re-Confirming</p>
                  <div>
                    <label className={FIELD_LABEL_CLASS}>Place of Incident</label>
                    <input
                      type="text"
                      value={draftPlace}
                      onChange={(e) => setDraftPlace(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-md border border-brand-rule text-xs text-brand-navy mt-1"
                    />
                  </div>
                  <div>
                    <label className={FIELD_LABEL_CLASS}>Statement of Complaint</label>
                    <textarea
                      rows={3}
                      value={draftStatement}
                      onChange={(e) => setDraftStatement(e.target.value)}
                      className="w-full p-2 rounded-md border border-brand-rule text-xs text-brand-navy mt-1"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDraftEdit(false)}
                      className="h-8 px-3 rounded-md border border-brand-rule text-xs font-semibold text-brand-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={confirmBusy}
                      className="h-8 px-3.5 rounded-md bg-brand-navy text-white text-xs font-semibold cursor-pointer"
                    >
                      Save Draft Changes
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {/* 3a2. Group 3: Inline Pending Correction/Voiding Requests for Captain */}
          {activeRole === "captain" && pendingEntryRequests.length > 0 && (
            <section className={`no-print ${CARD_CLASS} p-4 space-y-2.5 bg-blue-50/50 border-blue-200`}>
              <p className="text-xs font-bold text-brand-navy">
                Pending {pendingEntryRequests.length === 1 ? "Request" : "Requests"} Awaiting Captain Review
              </p>
              {pendingEntryRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3 rounded-md bg-white border border-brand-rule flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-brand-navy">
                      {req.requestType}
                      {req.fieldLabel ? ` · ${req.fieldLabel}` : ""}:{" "}
                      <span className="line-through text-brand-muted">{req.previousValue}</span> →{" "}
                      <span>{req.proposedValue}</span>
                    </p>
                    <p className="text-[11px] text-brand-muted">
                      By {req.requestedBy} · Reason: {req.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => reviewCorrectionRequest(req.id, "Approved")}
                      className="h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => reviewCorrectionRequest(req.id, "Rejected")}
                      className="h-7 px-2.5 rounded bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[11px] font-semibold cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* 3b. Lupon Quick Actions */}
          {activeRole === "lupon" && entry.status !== "Voided" && (
            <section className={`no-print ${CARD_CLASS} px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-indigo-50/40 border-indigo-200/80`}>
              <div>
                <p className="text-xs font-semibold text-brand-navy">Lupon Quick Actions</p>
                <p className="text-[11px] text-brand-muted">
                  Choose an action below to record your hearing note or update the mediation result.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerLuponAction("")}
                  className="h-8 px-3 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Log Mediation Hearing
                </button>
                <button
                  type="button"
                  onClick={() => triggerLuponAction("Resolved")}
                  className="h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Mark Resolved
                </button>
                <button
                  type="button"
                  onClick={() => triggerLuponAction("Resolved", true)}
                  className="h-8 px-3 rounded-md bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Resolved (CFA Issued)
                </button>
                <button
                  type="button"
                  onClick={() => triggerLuponAction("Withdrawn")}
                  className="h-8 px-3 rounded-md bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Mark Withdrawn
                </button>
              </div>
            </section>
          )}

          {/* 4. Parties Section: Two Equal-Width Side-by-Side Cards with Identical Row Structure */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            {/* Complainant Card */}
            <div className={`${CARD_CLASS} p-5 sm:p-6 flex flex-col gap-4`}>
              <div className="flex items-center justify-between gap-2 min-h-[22px]">
                <span className={FIELD_LABEL_CLASS}>Complainant</span>
              </div>

              {/* Name + Residency Badge */}
              <div className="space-y-2">
                <h3 className="font-display text-base font-semibold text-brand-navy leading-snug">
                  {entry.complainantName}
                </h3>
                <div>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      complainantIsOutside
                        ? "bg-slate-100 text-slate-700"
                        : "bg-blue-50 text-blue-700"
                    }`}
                  >
                    {complainantResidencyLabel}
                  </span>
                </div>
              </div>

              {/* Age / Sex / Civil Status (3 equal columns) */}
              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-brand-rule/80">
                <div>
                  <span className={FIELD_LABEL_CLASS}>Age</span>
                  <p className={`${FIELD_VALUE_CLASS} mt-1 inline-flex items-center gap-1`}>
                    {!revealed && entry.age !== null && (
                      <Lock className="w-3 h-3 text-brand-muted shrink-0" aria-hidden="true" />
                    )}
                    <span>{revealed ? entry.age ?? "—" : maskAge(entry.age)}</span>
                  </p>
                </div>
                <div>
                  <span className={FIELD_LABEL_CLASS}>Sex</span>
                  <p className={`${FIELD_VALUE_CLASS} mt-1`}>{entry.sex || "—"}</p>
                </div>
                <div>
                  <span className={FIELD_LABEL_CLASS}>Civil Status</span>
                  <p className={`${FIELD_VALUE_CLASS} mt-1`}>{entry.civilStatus || "—"}</p>
                </div>
              </div>

              {/* Address */}
              <div className="pt-3 border-t border-brand-rule/80">
                <span className={FIELD_LABEL_CLASS}>Address</span>
                <p className={`${FIELD_VALUE_CLASS} mt-1 flex items-start gap-1.5`}>
                  {!revealed && entry.complainantAddress && (
                    <Lock
                      className="w-3.5 h-3.5 text-brand-muted shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                  <span className="break-words">
                    {revealed
                      ? entry.complainantAddress || "—"
                      : maskEntryAddress(
                          entry.complainantAddressParts,
                          entry.complainantAddress
                        )}
                  </span>
                </p>
              </div>

              {/* Contact */}
              <div className="pt-3 border-t border-brand-rule/80">
                <span className={FIELD_LABEL_CLASS}>Contact</span>
                <p className={`${FIELD_VALUE_CLASS} mt-1 inline-flex items-center gap-1.5 tabular-nums`}>
                  {!revealed && entry.complainantContact && (
                    <Lock className="w-3.5 h-3.5 text-brand-muted shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {revealed
                      ? entry.complainantContact || "—"
                      : maskContact(entry.complainantContact)}
                  </span>
                </p>
              </div>
            </div>

            {/* Respondent Card (Identical Structure & Field Order) */}
            <div className={`${CARD_CLASS} p-5 sm:p-6 flex flex-col gap-4`}>
              <div className="flex items-center justify-between gap-2 min-h-[22px]">
                <span className={FIELD_LABEL_CLASS}>Respondent</span>
                {relatedMatches.length > 0 && (
                  <button
                    type="button"
                    onClick={handleJumpToRelated}
                    className="no-print inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold leading-tight transition-colors cursor-pointer"
                  >
                    <span>
                      {relatedMatches.length} prior{" "}
                      {relatedMatches.length === 1 ? "case" : "cases"}
                    </span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Name + Residency Badge */}
              <div className="space-y-2">
                <h3
                  className={`font-display text-base font-semibold leading-snug ${
                    entry.isUnidentified ? "italic text-brand-muted" : "text-brand-navy"
                  }`}
                >
                  {entry.respondentName}
                </h3>
                <div>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${respondentResidencyTone}`}
                  >
                    {respondentResidencyLabel}
                  </span>
                </div>
              </div>

              {/* Age / Sex / Civil Status (N/A on blotter form — "—" keeps rows aligned) */}
              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-brand-rule/80">
                <div>
                  <span className={FIELD_LABEL_CLASS}>Age</span>
                  <p className={`${FIELD_VALUE_CLASS} mt-1 text-brand-muted`}>—</p>
                </div>
                <div>
                  <span className={FIELD_LABEL_CLASS}>Sex</span>
                  <p className={`${FIELD_VALUE_CLASS} mt-1 text-brand-muted`}>—</p>
                </div>
                <div>
                  <span className={FIELD_LABEL_CLASS}>Civil Status</span>
                  <p className={`${FIELD_VALUE_CLASS} mt-1 text-brand-muted`}>—</p>
                </div>
              </div>

              {/* Address */}
              <div className="pt-3 border-t border-brand-rule/80">
                <span className={FIELD_LABEL_CLASS}>Address</span>
                <p className={`${FIELD_VALUE_CLASS} mt-1 flex items-start gap-1.5`}>
                  {!revealed && entry.respondentAddress && (
                    <Lock
                      className="w-3.5 h-3.5 text-brand-muted shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                  <span className="break-words">
                    {entry.respondentAddress
                      ? revealed
                        ? entry.respondentAddress
                        : maskEntryAddress(
                            entry.respondentAddressParts,
                            entry.respondentAddress
                          )
                      : "—"}
                  </span>
                </p>
              </div>

              {/* Contact */}
              <div className="pt-3 border-t border-brand-rule/80">
                <span className={FIELD_LABEL_CLASS}>Contact</span>
                <p className={`${FIELD_VALUE_CLASS} mt-1 inline-flex items-center gap-1.5 tabular-nums`}>
                  {!revealed && entry.respondentContact && (
                    <Lock className="w-3.5 h-3.5 text-brand-muted shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {revealed
                      ? entry.respondentContact || "—"
                      : maskContact(entry.respondentContact)}
                  </span>
                </p>
              </div>
            </div>
          </section>

          {/* 5. Incident Details Card */}
          <section className={`${CARD_CLASS} p-5 sm:p-6 space-y-5`}>
            <h2 className={SECTION_TITLE_CLASS}>Incident Details</h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div>
                <span className={FIELD_LABEL_CLASS}>Date &amp; Time</span>
                <p className={`${FIELD_VALUE_CLASS} mt-1.5`}>
                  {formatReadableDate(entry.incidentDate)} ·{" "}
                  {formatReadableTime(entry.incidentTime)}
                </p>
              </div>

              <div>
                <span className={FIELD_LABEL_CLASS}>Nature of Complaint</span>
                <p className={`${FIELD_VALUE_CLASS} mt-1.5`}>{entry.natureOfComplaint}</p>
              </div>

              <div>
                <span className={FIELD_LABEL_CLASS}>Location Zone</span>
                <p className={`${FIELD_VALUE_CLASS} mt-1.5`}>{entry.locationZone}</p>
              </div>
            </div>

            <div className="pt-4 border-t border-brand-rule/80">
              <span className={FIELD_LABEL_CLASS}>Place of Incident</span>
              <p
                className={`${FIELD_VALUE_CLASS} mt-1.5 no-print`}
                title={entry.placeOfIncident}
              >
                {deduplicatedPlace}
              </p>
              <p className={`${FIELD_VALUE_CLASS} mt-1.5 hidden print-only`}>
                {entry.placeOfIncident}
              </p>
            </div>
          </section>

          {/* 6. Statement of Complaint Card */}
          <section className={`${CARD_CLASS} p-5 sm:p-6 space-y-4`}>
            <h2 className={SECTION_TITLE_CLASS}>Statement of Complaint</h2>

            {/* Pending Verification / OCR Notice at Top of Statement Card */}
            {entry.verificationStatus === "Pending Verification" && (
              <div className="no-print rounded-md bg-amber-50 border border-amber-200 p-4 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs font-semibold text-amber-900">
                      Pending Verification · Excluded from dashboards and hotspot map
                    </p>
                    <p className="text-xs text-amber-800/90 mt-0.5 leading-relaxed">
                      Compare every OCR-extracted field against the physical handwritten blotter
                      sheet before confirming verification.
                    </p>
                  </div>
                </div>

                {canVerify ? (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label className="flex items-center gap-2 text-xs font-medium text-brand-navy cursor-pointer">
                      <input
                        type="checkbox"
                        checked={verifyChecked}
                        onChange={(e) => setVerifyChecked(e.target.checked)}
                        className="accent-brand-navy"
                      />
                      I have verified all extracted fields against the physical handwritten Blotter
                      Form.
                    </label>
                    <button
                      type="button"
                      disabled={!verifyChecked}
                      onClick={handleVerify}
                      className="h-8 px-3.5 rounded-md bg-brand-navy hover:bg-brand-royal disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark as Verified
                    </button>
                  </div>
                ) : (
                  <p className="text-xs font-medium text-amber-900">
                    Awaiting verification by a Desk Officer or the Barangay Captain.
                  </p>
                )}
              </div>
            )}

            <div className="text-[15px] leading-7 text-brand-navy whitespace-pre-wrap max-w-prose">
              {entry.statementOfComplaint}
            </div>

            {/* Attached Physical Form Scan (if uploaded) */}
            {entry.scanImageDataUrl && (
              <div className="no-print pt-2">
                <span className={`${FIELD_LABEL_CLASS} mb-2`}>Attached Physical Form Scan</span>
                <div className="border border-brand-rule rounded-md p-2 bg-brand-gray/40">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={entry.scanImageDataUrl}
                    alt="Scanned physical blotter form"
                    className="max-h-72 mx-auto rounded"
                  />
                </div>
              </div>
            )}

            {/* Muted Footer */}
            <footer className="pt-3 border-t border-brand-rule/80 flex flex-wrap items-center justify-between gap-2 text-xs text-brand-muted">
              <span>{entry.encodedBy ? `Recorded by: ${entry.encodedBy}` : ""}</span>
              <span>Encoded on {formatReadableDate(entry.dateFiled)}</span>
            </footer>
          </section>

          {/* 6b. Supplementary Info Card (Follow-Up Details without altering original blotter) */}
          {(supplementaryUpdates.length > 0 || canAddSupplementary) && (
            <section
              ref={suppSectionRef}
              id="supplementary-info"
              className={`${CARD_CLASS} p-5 sm:p-6 space-y-4 ${
                suppHighlighted ? "ring-2 ring-amber-400 border-amber-300" : ""
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className={SECTION_TITLE_CLASS}>Supplementary Information</h2>
                  <p className="text-xs text-brand-muted mt-0.5">
                    Follow-up details added to this incident without changing the original blotter or creating a new entry number.
                  </p>
                </div>
                {supplementaryUpdates.length > 0 && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold tabular-nums">
                    {supplementaryUpdates.length}{" "}
                    {supplementaryUpdates.length === 1 ? "addition" : "additions"}
                  </span>
                )}
              </div>

              {suppHighlighted && (
                <div className="no-print rounded-md bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  <strong>Same incident confirmed:</strong> Add the new follow-up details below. Your name and timestamp will be recorded automatically.
                </div>
              )}

              {supplementaryUpdates.length > 0 && (
                <ol className="space-y-2.5">
                  {supplementaryUpdates.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-md bg-emerald-50/50 border border-emerald-200/80 px-3.5 py-3 space-y-1.5"
                    >
                      <p className="text-sm text-brand-navy leading-relaxed whitespace-pre-wrap break-words">
                        {item.notes}
                      </p>
                      <p className="text-[11px] text-brand-muted">
                        Added by <strong className="text-brand-navy">{item.author}</strong> ·{" "}
                        {formatTimelineTimestamp(item.timestamp)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}

              {canAddSupplementary && (
                <form onSubmit={handleAddSupplementary} className="no-print space-y-3 pt-1">
                  <div>
                    <label htmlFor="supp-notes" className={`${FIELD_LABEL_CLASS} mb-1.5`}>
                      Add Supplementary Info
                    </label>
                    <textarea
                      ref={suppTextareaRef}
                      id="supp-notes"
                      rows={3}
                      value={suppNotes}
                      onChange={(e) => {
                        setSuppNotes(e.target.value);
                        if (suppSaved) setSuppSaved(false);
                        if (suppError) setSuppError(null);
                      }}
                      placeholder="e.g., Plate number ABC 1234 provided by complainant, witness name, or additional incident detail..."
                      className="w-full p-2.5 rounded-md bg-white border border-brand-rule text-xs text-brand-navy leading-relaxed focus:outline-none focus:border-brand-royal"
                    />
                  </div>

                  {suppError && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                      {suppError}
                    </p>
                  )}

                  {suppSaved && (
                    <p className="text-xs font-semibold text-emerald-700">
                      Supplementary info saved and recorded in the audit log.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-brand-muted">
                      Original details stay locked. Logged with your name and timestamp.
                    </span>
                    <button
                      type="submit"
                      disabled={suppSaving || !suppNotes.trim()}
                      className="h-9 px-4 rounded-md bg-brand-navy hover:bg-brand-royal disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      {suppSaving ? "Saving..." : "Save Supplementary Info"}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {/* Print-Only Signature & Endorsement Footer */}
          <div className="hidden print-only pt-8 mt-8 border-t border-black">
            <div className="grid grid-cols-2 gap-10 text-xs">
              <div>
                <p className="font-bold uppercase mb-10">Certified True Digital Extract:</p>
                <div className="border-t border-black pt-1">
                  <p className="font-bold">{entry.encodedBy}</p>
                  <p>Recorded by · Barangay Malamig</p>
                </div>
              </div>
              <div>
                <p className="font-bold uppercase mb-10">Noted By:</p>
                <div className="border-t border-black pt-1">
                  <p className="font-bold">PB {BARANGAY_INFO.punongBarangay}</p>
                  <p>Punong Barangay · Barangay Malamig, Mandaluyong</p>
                </div>
              </div>
            </div>
            {(entry.triageTrack === "Police" ||
              entry.triageTrack === "PNP Endorsement" ||
              entry.referredTo === "Police") && (
              <p className="mt-6 text-[11px] tabular-nums">
                PNP Endorsement Reference · PNP Mandaluyong Hotline: {BARANGAY_INFO.pnpHotline}
              </p>
            )}
          </div>
        </article>

        {/* 7. Sticky Right Sidebar (~35% -> 4/12 cols, Hidden on Print) */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-4 no-print min-w-0">
          {/* Desktop Tabbed Panel (Case Timeline | Add Update | Related Prior) */}
          <div className={`hidden lg:block ${CARD_CLASS} overflow-hidden`}>
            <div
              role="tablist"
              aria-label="Case activity and tools"
              className="flex border-b border-brand-rule bg-slate-50"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "timeline"}
                onClick={() => setActiveTab("timeline")}
                className={`flex-1 min-w-0 px-1.5 py-3 text-[11px] xl:text-xs font-semibold inline-flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
                  effectiveTab === "timeline"
                    ? "border-brand-navy text-brand-navy bg-white"
                    : "border-transparent text-brand-muted hover:text-brand-navy"
                }`}
              >
                <History className="hidden xl:block w-3.5 h-3.5 shrink-0" />
                <span>Timeline</span>
                <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] tabular-nums shrink-0">
                  {mergedTimeline.length}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "supplementary"}
                onClick={() => setActiveTab("supplementary")}
                className={`flex-1 min-w-0 px-1.5 py-3 text-[11px] xl:text-xs font-semibold inline-flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
                  effectiveTab === "supplementary"
                    ? "border-brand-navy text-brand-navy bg-white"
                    : "border-transparent text-brand-muted hover:text-brand-navy"
                }`}
              >
                <span>Supp. Info</span>
                {allSupplementaryItems.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold tabular-nums shrink-0">
                    {allSupplementaryItems.length}
                  </span>
                )}
              </button>

              {canAddUpdate && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === "addendum"}
                  onClick={() => setActiveTab("addendum")}
                  className={`flex-1 min-w-0 px-1.5 py-3 text-[11px] xl:text-xs font-semibold inline-flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
                    effectiveTab === "addendum"
                      ? "border-brand-navy text-brand-navy bg-white"
                      : "border-transparent text-brand-muted hover:text-brand-navy"
                  }`}
                >
                  <FilePlus2 className="hidden xl:block w-3.5 h-3.5 shrink-0" />
                  <span>Add Update</span>
                </button>
              )}

              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === "related"}
                onClick={() => setActiveTab("related")}
                className={`flex-1 min-w-0 px-1.5 py-3 text-[11px] xl:text-xs font-semibold inline-flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
                  effectiveTab === "related"
                    ? "border-brand-navy text-brand-navy bg-white"
                    : "border-transparent text-brand-muted hover:text-brand-navy"
                }`}
              >
                <ShieldAlert className="hidden xl:block w-3.5 h-3.5 shrink-0" />
                <span>Related</span>
                {relatedMatches.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-red-50 text-red-700 text-[10px] font-bold tabular-nums shrink-0">
                    {relatedMatches.length}
                  </span>
                )}
              </button>
            </div>

            <div className="p-5 max-h-[calc(100vh-16rem)] overflow-y-auto">
              {effectiveTab === "timeline" && timelinePanel}
              {effectiveTab === "supplementary" && supplementaryTabPanel}
              {effectiveTab === "addendum" && addendumPanel}
              {effectiveTab === "related" && relatedPanel}
            </div>
          </div>

          {/* Tablet & Mobile Stacked Sections (Exact Order: Timeline → Addendum Form → Related Records) */}
          <div className="lg:hidden space-y-4">
            <section className={`${CARD_CLASS} p-5 space-y-4`}>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-brand-rule">
                <h2 className={`${SECTION_TITLE_CLASS} inline-flex items-center gap-2`}>
                  <Clock className="w-4 h-4 text-brand-royal" />
                  Case Timeline
                </h2>
                <span className="text-xs text-brand-muted tabular-nums">
                  {mergedTimeline.length} {mergedTimeline.length === 1 ? "event" : "events"}
                </span>
              </div>
              {timelinePanel}
            </section>

            {canAddUpdate && (
              <section className={`${CARD_CLASS} p-5 space-y-4`}>
                <div className="pb-3 border-b border-brand-rule">
                  <h2 className={SECTION_TITLE_CLASS}>Add Update / Addendum</h2>
                </div>
                {addendumPanel}
              </section>
            )}

            <section
              ref={relatedSectionRef}
              id="related-prior-records"
              className={`${CARD_CLASS} p-5 space-y-4`}
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-brand-rule">
                <h2 className={SECTION_TITLE_CLASS}>Related Prior Records</h2>
                {relatedMatches.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 text-xs font-semibold tabular-nums">
                    {relatedMatches.length}
                  </span>
                )}
              </div>
              {relatedPanel}
            </section>
          </div>

          {/* Captain Tools (Collapsed Accordion when Locked; Single Muted Line when Unlocked) */}
          {captainToolsSection}
        </aside>
      </div>

      {/* Print While Masked Reminder Modal */}
      {showPrintMaskModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sensitive details are masked before printing"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
        >
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => setShowPrintMaskModal(false)}
          />
          <div className="relative bg-white w-full max-w-md rounded-lg border-t-4 border-t-brand-royal border border-brand-rule p-6 space-y-4 z-10 shadow-xl">
            <div className="flex items-start gap-2.5">
              <Lock className="w-5 h-5 text-brand-royal shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-base font-semibold text-brand-navy">
                  Sensitive Details Are Still Masked
                </h3>
                <p className="text-xs text-brand-muted mt-1 leading-relaxed">
                  Contact numbers, house addresses, and age are currently hidden (
                  <strong className="text-brand-navy">***</strong>). Choose whether to reveal them
                  before printing the official extract.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPrintMaskModal(false)}
                className="h-9 px-3.5 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-xs font-semibold text-brand-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePrintMasked}
                className="h-9 px-3.5 rounded-md bg-white hover:bg-brand-gray border border-brand-navy text-xs font-semibold text-brand-navy cursor-pointer"
              >
                Print Masked Copy
              </button>
              <button
                type="button"
                onClick={handleRevealAndPrint}
                className="h-9 px-4 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Reveal &amp; Print (Logged)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Void Confirmation Modal (Captain Only) */}
      {showVoidModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Approve Admin Void for ${entry.entryNo}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
        >
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => setShowVoidModal(false)}
          />
          <form
            onSubmit={handleConfirmVoid}
            className="relative bg-white w-full max-w-md rounded-lg border-t-4 border-t-[#DC2626] border border-brand-rule p-6 space-y-4 z-10 shadow-xl"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-base font-semibold text-brand-navy">
                  Approve Admin Void — {entry.entryNo}
                </h3>
                <p className="text-xs text-brand-muted mt-1 leading-relaxed">
                  Records are never permanently deleted. Voiding marks the blotter as{" "}
                  <strong>Voided</strong>, excludes it from analytics, and writes your reason to
                  the System Activity Log.
                </p>
              </div>
            </div>

            <div>
              <label className={`${FIELD_LABEL_CLASS} mb-1.5`}>
                Documented Reason for Voiding <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g., Duplicate encoding of Book 2, p. 11"
                className="w-full p-2.5 rounded-md border border-brand-rule text-xs text-brand-navy focus:outline-none focus:border-[#DC2626]"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVoidModal(false)}
                className="h-9 px-4 rounded-md bg-white hover:bg-brand-gray border border-brand-rule text-xs font-semibold text-brand-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-md bg-[#DC2626] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors"
              >
                Confirm Admin Void
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
