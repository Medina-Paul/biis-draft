"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Lock,
  Printer,
  ShieldAlert,
} from "lucide-react";
import { useBiis } from "@/components/BiisProvider";
import { AccessRestricted } from "@/components/AccessRestricted";
import { useAuditOnPrint } from "@/components/useAuditOnPrint";
import { ROLE_META } from "@/components/BiisProvider";
import { CORRECTABLE_FIELDS, type CorrectableField } from "@/lib/corrections";
import { StatusBadge, TrackBadge, VerificationBadge } from "@/components/StatusBadge";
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
  REVEAL_REASONS,
  type RevealReason,
} from "@/lib/privacy";
import type { CaseStatus, CaseUpdate } from "@/lib/types";

export default function BlotterDetailPage() {
  const params = useParams<{ id: string }>();
  const {
    entries,
    activeRole,
    lockEntry,
    addCaseUpdate,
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
    useState<CaseUpdate["updateType"]>("lupon_hearing");
  const [newStatus, setNewStatus] = useState<CaseStatus | "">("");
  const [notes, setNotes] = useState("");
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  // Sensitive fields stay masked until revealed for this record, with an audited reason.
  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  const [revealReason, setRevealReason] = useState<RevealReason>(REVEAL_REASONS[0]);
  const [verifyChecked, setVerifyChecked] = useState(false);
  const [referralTarget, setReferralTarget] = useState<string>(ADJACENT_BARANGAYS[0]);
  const [corrField, setCorrField] = useState<CorrectableField>("natureOfComplaint");
  const [corrValue, setCorrValue] = useState("");
  const [corrReason, setCorrReason] = useState("");
  const [corrError, setCorrError] = useState<string | null>(null);

  // Audit entry whenever this record is printed (button or Ctrl+P).
  useAuditOnPrint(
    entry ? entry.entryNo : params.id,
    entry ? `Printed official Barangay Malamig blotter extract (${entry.logbookRef}).` : "",
    Boolean(entry) && canViewCase(activeRole, entry?.status ?? "Active")
  );

  const relatedMatches = useMemo(() => {
    if (!entry || entry.isUnidentified) return [];
    return findPotentialMatches(
      entry.respondentName,
      entries.filter(
        (e) =>
          e.id !== entry.id && e.status !== "Voided" && canViewCase(activeRole, e.status)
      ),
      0.45
    );
  }, [entry, entries, activeRole]);

  if (entry && !canViewCase(activeRole, entry.status)) {
    return (
      <AccessRestricted
        attempted={`record ${entry.entryNo}`}
        note="This case is outside the statuses your role handles."
      />
    );
  }

  if (!entry) {
    return (
      <div className="swiss-grid-card p-10 text-center space-y-4">
        <p className="tabular-nums text-xs uppercase text-brand-muted">404 · Record Not Found</p>
        <h1 className="font-display text-xl font-bold text-brand-navy">
          Blotter record could not be located.
        </h1>
        <Link
          href="/blotter"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-navy text-white text-xs font-bold uppercase tracking-wider"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Registry
        </Link>
      </div>
    );
  }

  const revealed = revealedFor === entry.id;
  const canReveal = can(activeRole, "reveal");
  const canVerify = can(activeRole, "verify");
  const statusOptions = allowedStatusChanges(activeRole);
  const updateTypeOptions = allowedUpdateTypes(activeRole);
  const UPDATE_TYPE_LABELS: Record<CaseUpdate["updateType"], string> = {
    lupon_hearing: "Lupon Hearing / Mediation Note",
    status_change: "Status / Triage Update",
    endorsement: "PNP / External Endorsement Note",
    addendum: "Post-Lock Narrative Addendum",
    admin_void: "Admin Void",
  };

  const handleReveal = () => {
    setRevealedFor(entry.id);
    recordAudit(
      "VIEW_SENSITIVE",
      entry.entryNo,
      `Revealed contact numbers, addresses and age. Reason: ${revealReason}.`
    );
  };

  const handleVerify = () => {
    if (!verifyChecked) return;
    verifyEntry(entry.id);
    setVerifyChecked(false);
  };

  // The PRINT_EXTRACT audit entry is written by useAuditOnPrint when printing starts.
  const handlePrint = () => {
    window.print();
  };

  const handleAddUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!notes.trim()) return;
    const chosenStatus = newStatus ? (newStatus as CaseStatus) : undefined;
    const referredTo =
      chosenStatus === "Referred External"
        ? referralTarget
        : chosenStatus === "Endorsed to PNP"
        ? "PNP Mandaluyong Station"
        : undefined;
    addCaseUpdate(entry.id, {
      updateType,
      notes,
      newStatus: chosenStatus,
      referredTo,
    });
    setNotes("");
    setNewStatus("");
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

  return (
    <div className="space-y-6">
      {/* Top Action Bar (Hidden on Print) */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <Link
          href="/blotter"
          className="inline-flex items-center gap-1.5 tabular-nums text-xs font-bold uppercase tracking-wider text-brand-navy hover:text-brand-royal"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Registry
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {!entry.isLocked && entry.status !== "Voided" && can(activeRole, "lock") && (
            <button
              type="button"
              onClick={() => lockEntry(entry.id)}
              className="h-9 px-3.5 bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              Finalize & Lock Narrative
            </button>
          )}

          {can(activeRole, "void") && entry.status !== "Voided" && (
            <button
              type="button"
              onClick={() => setShowVoidModal(true)}
              className="h-9 px-3.5 bg-white hover:bg-[#FEF2F2] border border-[#DC2626] text-[#DC2626] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <Ban className="w-3.5 h-3.5" />
              Admin Void Record
            </button>
          )}

          <button
            type="button"
            onClick={handlePrint}
            className="h-9 px-4 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Official Extract
          </button>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 8 Cols: Printable Official Barangay Malamig Blotter Sheet */}
        <article className="lg:col-span-8 swiss-grid-card print-sheet overflow-hidden">
          {/* Official Header Strip (Echoes Physical Spiral Form) */}
          <div className="bg-brand-navy text-white px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="tabular-nums text-[10px] uppercase tracking-[0.2em] text-brand-gold">
                Republic of the Philippines · {BARANGAY_INFO.city}
              </p>
              <h1 className="font-display text-xl font-extrabold tracking-wide uppercase mt-0.5">
                {BARANGAY_INFO.name} — BLOTTER FORM
              </h1>
              <p className="text-[11px] text-white/75 mt-0.5">
                {BARANGAY_INFO.address} · Tel: {BARANGAY_INFO.phones.join(" / ")}
              </p>
            </div>
            <div className="text-left sm:text-right tabular-nums">
              <div className="text-sm font-bold text-white">{entry.entryNo}</div>
              <div className="text-[11px] text-brand-gold">{entry.logbookRef}</div>
              <div className="text-[10px] text-white/70 mt-0.5">
                Filed: {entry.dateFiled}
              </div>
            </div>
          </div>

          {/* Status & Integrity Strip */}
          <div className="px-6 py-3 bg-brand-gray border-b border-brand-rule flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <TrackBadge track={entry.triageTrack} />
              <StatusBadge status={entry.status} />
              <VerificationBadge status={entry.verificationStatus} />
              {(entry.corrections?.length ?? 0) > 0 && (
                <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-brand-gray text-brand-navy border border-brand-navy">
                  Corrected ({entry.corrections?.length})
                </span>
              )}
              {entry.addressNeedsReview && can(activeRole, "overview_full") && (
                <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-[#FEF6E7] text-[#92400E] border border-[#D97706]">
                  Address needs review
                </span>
              )}
              {!entry.withinJurisdiction && (
                <span className="px-2 py-0.5 text-[10px] tabular-nums font-bold uppercase bg-[#FCECF2] text-[#9B1C48] border border-[#C24470]">
                  Referred: {entry.referredTo ?? "External Barangay"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 tabular-nums text-[11px] text-brand-muted">
              {entry.isLocked ? (
                <span className="inline-flex items-center gap-1 font-bold text-brand-navy">
                  <Lock className="w-3 h-3" />
                  LOCKED (APPEND-ONLY)
                </span>
              ) : (
                <span>OPEN DRAFT</span>
              )}
            </div>
          </div>

          {/* Pending verification notice + verify action (hidden on print) */}
          {entry.verificationStatus === "Pending Verification" && (
            <div className="no-print px-6 py-4 bg-[#FEF6E7] border-b border-[#D97706] space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#92400E]">
                Pending Verification · excluded from dashboards and the hotspot map
              </p>
              <p className="text-xs text-[#78350F] leading-relaxed">
                Fields extracted from the scan have a gold left border in the encoder and must be compared with the physical form by a Desk Officer or the Captain.
              </p>
              {canVerify ? (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs font-semibold text-brand-navy cursor-pointer">
                    <input
                      type="checkbox"
                      checked={verifyChecked}
                      onChange={(e) => setVerifyChecked(e.target.checked)}
                      className="accent-brand-navy"
                    />
                    I have verified all extracted fields against the physical handwritten Blotter Form.
                  </label>
                  <button
                    type="button"
                    disabled={!verifyChecked}
                    onClick={handleVerify}
                    className="h-9 px-4 bg-brand-royal hover:bg-brand-navy disabled:opacity-50 disabled:hover:bg-brand-royal text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark as Verified
                  </button>
                </div>
              ) : (
                <p className="text-xs font-semibold text-[#92400E]">
                  Awaiting verification by a Desk Officer or the Barangay Captain.
                </p>
              )}
            </div>
          )}

          {/* Sensitive-field masking control (hidden on print) */}
          <div className="no-print px-6 py-3 border-b border-brand-rule bg-white flex flex-wrap items-center gap-3">
            <span className="swiss-label">
              Contact numbers, addresses and age:{" "}
              <span className={revealed ? "text-[#92400E]" : "text-brand-navy"}>
                {revealed ? "REVEALED" : "MASKED"}
              </span>
            </span>
            {canReveal && !revealed && (
              <>
                <select
                  aria-label="Reason for revealing sensitive fields"
                  value={revealReason}
                  onChange={(e) => setRevealReason(e.target.value as RevealReason)}
                  className="h-8 px-2 bg-white border border-brand-rule text-xs font-medium"
                >
                  {REVEAL_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleReveal}
                  className="h-8 px-3 bg-white hover:bg-brand-gray border border-brand-navy text-brand-navy text-xs font-bold uppercase tracking-wider"
                >
                  Reveal (logged)
                </button>
              </>
            )}
            {revealed && (
              <button
                type="button"
                onClick={() => setRevealedFor(null)}
                className="h-8 px-3 bg-white hover:bg-brand-gray border border-brand-rule text-brand-muted text-xs font-bold uppercase tracking-wider"
              >
                Re-mask
              </button>
            )}
          </div>

          {/* Structured 1:1 Form Data Grid */}
          <div className="p-6 space-y-6">
            {/* Parties Table */}
            <div className="grid grid-cols-1 md:grid-cols-2 border border-brand-rule">
              <div className="p-4 border-b md:border-b-0 md:border-r border-brand-rule space-y-2">
                <span className="swiss-label text-brand-navy block">Complainant</span>
                <p className="text-base font-bold text-brand-navy">
                  {entry.complainantName}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1 text-xs tabular-nums text-brand-muted">
                  <div>
                    <span className="block text-[10px] uppercase">Age</span>
                    <span className="text-brand-navy font-semibold">
                      {revealed ? entry.age ?? "—" : maskAge(entry.age)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase">Sex</span>
                    <span className="text-brand-navy font-semibold">{entry.sex}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase">Civil Status</span>
                    <span className="text-brand-navy font-semibold">
                      {entry.civilStatus}
                    </span>
                  </div>
                </div>
                <div className="text-xs pt-1">
                  <span className="text-brand-muted">Address: </span>
                  <span className="text-brand-navy">
                    {revealed
                      ? entry.complainantAddress
                      : maskEntryAddress(entry.complainantAddressParts, entry.complainantAddress)}
                  </span>
                </div>
                <div className="text-xs tabular-nums">
                  <span className="text-brand-muted">Contact: </span>
                  <span className="text-brand-navy">
                    {revealed
                      ? entry.complainantContact || "—"
                      : maskContact(entry.complainantContact)}
                  </span>
                </div>
              </div>

              <div className="p-4 space-y-2">
                <span className="swiss-label text-brand-navy block">Respondent</span>
                <p
                  className={`text-base font-bold ${
                    entry.isUnidentified ? "tabular-nums text-[#9B1C48]" : "text-brand-navy"
                  }`}
                >
                  {entry.respondentName}
                </p>
                <div className="text-xs">
                  <span className="text-brand-muted">Residency: </span>
                  <span className="font-semibold text-brand-navy">
                    {entry.isUnidentified
                      ? "Unidentified Suspect"
                      : entry.respondentIsResident
                      ? "Barangay Malamig Resident"
                      : "Non-Resident (Outside Venue)"}
                  </span>
                </div>
                <div className="text-xs pt-1">
                  <span className="text-brand-muted">Address: </span>
                  <span className="text-brand-navy">
                    {entry.respondentAddress
                      ? revealed
                        ? entry.respondentAddress
                        : maskEntryAddress(entry.respondentAddressParts, entry.respondentAddress)
                      : "Not known / Not stated"}
                  </span>
                </div>
                <div className="text-xs tabular-nums">
                  <span className="text-brand-muted">Contact: </span>
                  <span className="text-brand-navy">
                    {revealed
                      ? entry.respondentContact || "—"
                      : maskContact(entry.respondentContact)}
                  </span>
                </div>
              </div>
            </div>

            {/* Incident Metadata Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 border border-brand-rule divide-y sm:divide-y-0 sm:divide-x divide-brand-rule bg-brand-gray">
              <div className="p-3.5">
                <span className="swiss-label block">Date & Time of Incident</span>
                <span className="tabular-nums text-sm font-bold text-brand-navy mt-1 block tabular-nums">
                  {entry.incidentDate} · {entry.incidentTime}
                </span>
              </div>
              <div className="p-3.5">
                <span className="swiss-label block">Nature of Complaint</span>
                <span className="text-sm font-bold text-brand-navy mt-1 block">
                  {entry.natureOfComplaint}
                </span>
              </div>
              <div className="p-3.5">
                <span className="swiss-label block">Location Zone</span>
                <span className="text-xs font-semibold text-brand-navy mt-1 block">
                  {entry.locationZone}
                </span>
              </div>
            </div>

            <div>
              <span className="swiss-label block mb-1">Place of Incident</span>
              <p className="text-sm font-medium text-brand-navy p-3 border border-brand-rule bg-white">
                {entry.placeOfIncident}
              </p>
            </div>

            {/* Statement of Complaint */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="swiss-label text-brand-navy">Statement of Complaint</span>
                <span className="tabular-nums text-[10px] text-brand-muted">
                  Encoded by: {entry.encodedBy}
                </span>
              </div>
              <div className="p-4 border border-brand-rule bg-white text-sm leading-relaxed text-brand-navy whitespace-pre-wrap min-h-[120px]">
                {entry.statementOfComplaint}
              </div>
            </div>

            {/* Attached Physical Form Scan (if uploaded) */}
            {entry.scanImageDataUrl && (
              <div className="no-print">
                <span className="swiss-label block mb-2">Attached Physical Form Scan</span>
                <div className="border border-brand-rule p-2 bg-brand-gray">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={entry.scanImageDataUrl}
                    alt="Scanned physical blotter form"
                    className="max-h-72 mx-auto"
                  />
                </div>
              </div>
            )}

            {/* Print-Only Signature & Endorsement Footer */}
            <div className="hidden print-only pt-8 mt-8 border-t border-black">
              <div className="grid grid-cols-2 gap-10 text-xs">
                <div>
                  <p className="font-bold uppercase mb-10">Certified True Digital Extract:</p>
                  <div className="border-t border-black pt-1">
                    <p className="font-bold">{entry.encodedBy}</p>
                    <p>Desk Officer / Encoder · Barangay Malamig</p>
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
              {entry.triageTrack === "PNP Endorsement" && (
                <p className="mt-6 text-[11px] tabular-nums">
                  PNP Endorsement Reference · PNP Mandaluyong Hotline: {BARANGAY_INFO.pnpHotline}
                </p>
              )}
            </div>
          </div>
        </article>

        {/* Right 4 Cols: Related Repeat Matches & Case Timeline (Hidden on Print) */}
        <aside className="lg:col-span-4 space-y-6 no-print">
          {/* Repeat Respondent Cross-Link Box */}
          {relatedMatches.length > 0 && (
            <div className="swiss-grid-card p-5 border-t-4 border-t-[#DC2626] space-y-3">
              <div className="flex items-center justify-between">
                <span className="swiss-label text-[#DC2626]">Related Prior Records</span>
                <ShieldAlert className="w-4 h-4 text-[#DC2626]" />
              </div>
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
                    className="py-2.5 flex items-center justify-between gap-2 hover:bg-brand-gray px-1 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="tabular-nums text-xs font-bold text-brand-navy">
                        {other.entryNo}
                      </p>
                      <p className="text-[11px] text-brand-muted truncate">
                        {other.dateFiled} · {other.natureOfComplaint}
                      </p>
                    </div>
                    <StatusBadge status={other.status} />
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Append-Only Triage & Addendum Form */}
          {entry.status !== "Voided" && can(activeRole, "update_status") && (
            <form onSubmit={handleAddUpdate} className="swiss-grid-card p-5 space-y-3 border-t-4 border-t-brand-royal">
              <div>
                <span className="swiss-label text-brand-royal">Append-Only Case Log</span>
                <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                  Add Update / Addendum
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-brand-muted mb-1">
                    Update Type
                  </label>
                  <select
                    value={updateType}
                    onChange={(e) =>
                      setUpdateType(e.target.value as CaseUpdate["updateType"])
                    }
                    className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs font-medium"
                  >
                    {updateTypeOptions.map((t) => (
                      <option key={t} value={t}>
                        {UPDATE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-brand-muted mb-1">
                    Update Case Status (Optional)
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as CaseStatus | "")}
                    className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs font-medium"
                  >
                    <option value="">Keep Current ({entry.status})</option>
                    {statusOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {newStatus === "Referred External" && (
                  <div>
                    <label
                      htmlFor="referral-target"
                      className="block text-[11px] font-bold uppercase text-brand-muted mb-1"
                    >
                      Referred to
                    </label>
                    <select
                      id="referral-target"
                      value={referralTarget}
                      onChange={(e) => setReferralTarget(e.target.value)}
                      className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs font-medium"
                    >
                      {ADJACENT_BARANGAYS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold uppercase text-brand-muted mb-1">
                    Notes / Resolution Details
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Record hearing outcome, patrol dispatch note, or correction addendum..."
                    className="w-full p-2.5 bg-white border border-brand-rule text-xs leading-relaxed focus:outline-none focus:border-brand-royal"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-9 bg-brand-navy hover:bg-brand-royal text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Append to Case Timeline
              </button>
            </form>
          )}

          {/* Status & referral history (append-only) */}
          <div className="swiss-grid-card p-5 space-y-3">
            <div className="pb-2 border-b border-brand-rule">
              <span className="swiss-label">Append-only</span>
              <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                Status & Referral History
              </h2>
            </div>
            {(entry.statusHistory?.length ?? 0) === 0 ? (
              <p className="text-xs text-brand-muted">
                No status or referral changes recorded since encoding. Current status:{" "}
                <strong className="text-brand-navy">{entry.status}</strong>.
              </p>
            ) : (
              <ol className="space-y-3">
                {[...(entry.statusHistory ?? [])].reverse().map((h) => (
                  <li key={h.id} className="pl-3 border-l-2 border-brand-navy space-y-0.5">
                    <p className="text-xs font-bold text-brand-navy">
                      {h.kind === "status"
                        ? "Status"
                        : h.kind === "track"
                        ? "Triage track"
                        : "Referral"}
                      : {h.from} → {h.to}
                    </p>
                    {h.referredTo && (
                      <p className="text-xs text-brand-navy">Referred to: {h.referredTo}</p>
                    )}
                    <p className="text-xs text-brand-muted">Reason: {h.reason}</p>
                    <p className="text-[10px] text-brand-muted tabular-nums">
                      {h.actor} ({ROLE_META[h.role].short}) ·{" "}
                      {h.timestamp.replace("T", " ").slice(0, 16)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* Corrections to a locked entry (Captain only) */}
          {can(activeRole, "correct") && entry.status !== "Voided" && (
            <form
              onSubmit={handleCorrect}
              className="swiss-grid-card p-5 space-y-3 border-t-4 border-t-brand-royal"
            >
              <div>
                <span className="swiss-label text-brand-royal">Captain only</span>
                <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                  Correct Locked Entry
                </h2>
                <p className="text-[11px] text-brand-muted mt-1 leading-relaxed">
                  A written reason is required. The previous value is kept in the correction history and the change is audited.
                </p>
              </div>

              {!entry.isLocked ? (
                <p className="text-xs text-brand-muted">
                  This entry is not locked yet. Corrections apply to locked entries only.
                </p>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="corr-field"
                      className="block text-[11px] font-bold uppercase text-brand-muted mb-1"
                    >
                      Field to correct
                    </label>
                    <select
                      id="corr-field"
                      value={corrField}
                      onChange={(e) => {
                        setCorrField(e.target.value as CorrectableField);
                        setCorrValue("");
                      }}
                      className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs font-medium"
                    >
                      {(Object.keys(CORRECTABLE_FIELDS) as CorrectableField[]).map((f) => (
                        <option key={f} value={f}>
                          {CORRECTABLE_FIELDS[f]}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-brand-muted mt-1">
                      Current value: <strong className="text-brand-navy">{String(entry[corrField])}</strong>
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="corr-value"
                      className="block text-[11px] font-bold uppercase text-brand-muted mb-1"
                    >
                      Corrected value
                    </label>
                    {correctionOptions ? (
                      <select
                        id="corr-value"
                        value={corrValue}
                        onChange={(e) => setCorrValue(e.target.value)}
                        className="w-full h-9 px-2.5 bg-white border border-brand-rule text-xs font-medium"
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
                        id="corr-value"
                        rows={corrField === "statementOfComplaint" ? 4 : 2}
                        value={corrValue}
                        onChange={(e) => setCorrValue(e.target.value)}
                        className="w-full p-2.5 bg-white border border-brand-rule text-xs leading-relaxed"
                      />
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="corr-reason"
                      className="block text-[11px] font-bold uppercase text-brand-muted mb-1"
                    >
                      Reason for correction <span className="text-[#DC2626]">*</span>
                    </label>
                    <textarea
                      id="corr-reason"
                      rows={2}
                      value={corrReason}
                      onChange={(e) => setCorrReason(e.target.value)}
                      placeholder="e.g., Spelling differs from the paper form (Book 2, p. 5)"
                      className="w-full p-2.5 bg-white border border-brand-rule text-xs leading-relaxed"
                    />
                  </div>

                  {corrError && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                      {corrError}
                    </p>
                  )}

                  <button
                    type="submit"
                    className="w-full h-9 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider transition-colors"
                  >
                    Apply correction
                  </button>
                </>
              )}
            </form>
          )}

          {/* Correction history (previous values are kept) */}
          {(entry.corrections?.length ?? 0) > 0 && (
            <div className="swiss-grid-card p-5 space-y-3">
              <div className="pb-2 border-b border-brand-rule">
                <span className="swiss-label">Corrected</span>
                <h2 className="font-display text-base font-bold text-brand-navy mt-0.5">
                  Correction History
                </h2>
              </div>
              <ol className="space-y-3">
                {[...(entry.corrections ?? [])].reverse().map((c) => (
                  <li key={c.id} className="pl-3 border-l-2 border-brand-royal space-y-0.5">
                    <p className="text-xs font-bold text-brand-navy">{c.fieldLabel}</p>
                    <p className="text-xs text-brand-muted break-words">
                      Previous: <span className="text-brand-navy">{c.previousValue}</span>
                    </p>
                    <p className="text-xs text-brand-muted break-words">
                      Now: <span className="text-brand-navy">{c.newValue}</span>
                    </p>
                    <p className="text-xs text-brand-muted">Reason: {c.reason}</p>
                    <p className="text-[10px] text-brand-muted tabular-nums">
                      {c.actor} ({ROLE_META[c.role].short}) ·{" "}
                      {c.timestamp.replace("T", " ").slice(0, 16)}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Case History Timeline */}
          <div className="swiss-grid-card p-5 space-y-4">
            <div className="pb-2 border-b border-brand-rule flex items-center justify-between">
              <span className="swiss-label">Case Timeline</span>
              <span className="tabular-nums text-[11px] text-brand-muted">
                {entry.updates.length} events
              </span>
            </div>

            <div className="space-y-4">
              {[...entry.updates].reverse().map((u) => (
                <div
                  key={u.id}
                  className="pl-3 border-l-2 border-brand-royal space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="tabular-nums text-[10px] font-bold uppercase text-brand-navy">
                      {u.updateType.replace("_", " ")}
                    </span>
                    <span className="tabular-nums text-[10px] text-brand-muted tabular-nums">
                      {u.timestamp.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-xs text-brand-navy leading-relaxed">{u.notes}</p>
                  <p className="text-[10px] text-brand-muted">By: {u.author}</p>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Admin Void Modal (Captain Only) */}
      {showVoidModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print">
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => setShowVoidModal(false)}
          />
          <form
            onSubmit={handleConfirmVoid}
            className="relative bg-white w-full max-w-md border-t-4 border-t-[#DC2626] border border-brand-rule p-6 space-y-4 z-10"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-base font-bold text-brand-navy">
                  Approve Admin Void — {entry.entryNo}
                </h3>
                <p className="text-xs text-brand-muted mt-1">
                  Records are never permanently deleted. Voiding marks the blotter as{" "}
                  <strong>Voided</strong>, excludes it from analytics, and writes your reason to the RA 10173 Audit Log.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-brand-navy mb-1">
                Documented Reason for Voiding <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g., Duplicate encoding of Book 2, p. 11"
                className="w-full p-2.5 border border-brand-rule text-xs focus:outline-none focus:border-[#DC2626]"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVoidModal(false)}
                className="h-9 px-4 bg-white border border-brand-rule text-xs font-bold uppercase text-brand-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 bg-[#DC2626] hover:bg-[#991B1B] text-white text-xs font-bold uppercase tracking-wider"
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
