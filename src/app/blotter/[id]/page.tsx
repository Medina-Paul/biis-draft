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
import { StatusBadge, TrackBadge } from "@/components/StatusBadge";
import { findPotentialMatches } from "@/lib/fuzzy-match";
import { BARANGAY_INFO } from "@/lib/malamig-zones";
import type { CaseStatus, CaseUpdate } from "@/lib/types";

export default function BlotterDetailPage() {
  const params = useParams<{ id: string }>();
  const {
    entries,
    activeRole,
    lockEntry,
    addCaseUpdate,
    voidEntry,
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

  const relatedMatches = useMemo(() => {
    if (!entry || entry.isUnidentified) return [];
    return findPotentialMatches(
      entry.respondentName,
      entries.filter((e) => e.id !== entry.id && e.status !== "Voided"),
      0.45
    );
  }, [entry, entries]);

  if (!entry) {
    return (
      <div className="swiss-grid-card p-10 text-center space-y-4">
        <p className="font-mono text-xs uppercase text-[#525866]">404 · Record Not Found</p>
        <h1 className="font-display text-xl font-bold text-[#111318]">
          Blotter record could not be located.
        </h1>
        <Link
          href="/blotter"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#002366] text-white text-xs font-bold uppercase tracking-wider"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Registry
        </Link>
      </div>
    );
  }

  const handlePrint = () => {
    recordAudit(
      "PRINT_EXTRACT",
      entry.entryNo,
      `Printed official Barangay Malamig blotter extract (${entry.logbookRef}).`
    );
    window.print();
  };

  const handleAddUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!notes.trim()) return;
    addCaseUpdate(entry.id, {
      updateType,
      notes,
      newStatus: newStatus ? (newStatus as CaseStatus) : undefined,
    });
    setNotes("");
    setNewStatus("");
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
          className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-[#002366] hover:text-[#1E73BE]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Registry
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {!entry.isLocked && entry.status !== "Voided" && (
            <button
              type="button"
              onClick={() => lockEntry(entry.id)}
              className="h-9 px-3.5 bg-white hover:bg-[#F5F6F8] border border-[#002366] text-[#002366] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              Finalize & Lock Narrative
            </button>
          )}

          {activeRole === "captain" && entry.status !== "Voided" && (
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
            className="h-9 px-4 bg-[#1E73BE] hover:bg-[#002366] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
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
          <div className="bg-[#111318] text-white px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#6EC1E4]">
                Republic of the Philippines · {BARANGAY_INFO.city}
              </p>
              <h1 className="font-display text-xl font-extrabold tracking-wide uppercase mt-0.5">
                {BARANGAY_INFO.name} — BLOTTER FORM
              </h1>
              <p className="text-[11px] text-white/75 mt-0.5">
                {BARANGAY_INFO.address} · Tel: {BARANGAY_INFO.phones.join(" / ")}
              </p>
            </div>
            <div className="text-left sm:text-right font-mono">
              <div className="text-sm font-bold text-white">{entry.entryNo}</div>
              <div className="text-[11px] text-[#6EC1E4]">{entry.logbookRef}</div>
              <div className="text-[10px] text-white/70 mt-0.5">
                Filed: {entry.dateFiled}
              </div>
            </div>
          </div>

          {/* Status & Integrity Strip */}
          <div className="px-6 py-3 bg-[#F5F6F8] border-b border-[#D8DCE3] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <TrackBadge track={entry.triageTrack} />
              <StatusBadge status={entry.status} />
              {!entry.withinJurisdiction && (
                <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-[#FCECF2] text-[#9B1C48] border border-[#C24470]">
                  Referred: {entry.referredTo ?? "External Barangay"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#525866]">
              {entry.isLocked ? (
                <span className="inline-flex items-center gap-1 font-bold text-[#002366]">
                  <Lock className="w-3 h-3" />
                  LOCKED (APPEND-ONLY)
                </span>
              ) : (
                <span>OPEN DRAFT</span>
              )}
            </div>
          </div>

          {/* Structured 1:1 Form Data Grid */}
          <div className="p-6 space-y-6">
            {/* Parties Table */}
            <div className="grid grid-cols-1 md:grid-cols-2 border border-[#D8DCE3]">
              <div className="p-4 border-b md:border-b-0 md:border-r border-[#D8DCE3] space-y-2">
                <span className="swiss-label text-[#002366] block">Complainant</span>
                <p className="text-base font-bold text-[#111318]">
                  {entry.complainantName}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1 text-xs font-mono text-[#525866]">
                  <div>
                    <span className="block text-[10px] uppercase">Age</span>
                    <span className="text-[#111318] font-semibold">
                      {entry.age ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase">Sex</span>
                    <span className="text-[#111318] font-semibold">{entry.sex}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase">Civil Status</span>
                    <span className="text-[#111318] font-semibold">
                      {entry.civilStatus}
                    </span>
                  </div>
                </div>
                <div className="text-xs pt-1">
                  <span className="text-[#525866]">Address: </span>
                  <span className="text-[#111318]">{entry.complainantAddress}</span>
                </div>
                <div className="text-xs font-mono">
                  <span className="text-[#525866]">Contact: </span>
                  <span className="text-[#111318]">
                    {entry.complainantContact || "—"}
                  </span>
                </div>
              </div>

              <div className="p-4 space-y-2">
                <span className="swiss-label text-[#002366] block">Respondent</span>
                <p
                  className={`text-base font-bold ${
                    entry.isUnidentified ? "font-mono text-[#9B1C48]" : "text-[#111318]"
                  }`}
                >
                  {entry.respondentName}
                </p>
                <div className="text-xs">
                  <span className="text-[#525866]">Residency: </span>
                  <span className="font-semibold text-[#111318]">
                    {entry.isUnidentified
                      ? "Unidentified Suspect"
                      : entry.respondentIsResident
                      ? "Barangay Malamig Resident"
                      : "Non-Resident (Outside Venue)"}
                  </span>
                </div>
                <div className="text-xs pt-1">
                  <span className="text-[#525866]">Address: </span>
                  <span className="text-[#111318]">
                    {entry.respondentAddress || "Not known / Not stated"}
                  </span>
                </div>
                <div className="text-xs font-mono">
                  <span className="text-[#525866]">Contact: </span>
                  <span className="text-[#111318]">
                    {entry.respondentContact || "—"}
                  </span>
                </div>
              </div>
            </div>

            {/* Incident Metadata Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#D8DCE3] divide-y sm:divide-y-0 sm:divide-x divide-[#D8DCE3] bg-[#F7F8FA]">
              <div className="p-3.5">
                <span className="swiss-label block">Date & Time of Incident</span>
                <span className="font-mono text-sm font-bold text-[#111318] mt-1 block tabular-nums">
                  {entry.incidentDate} · {entry.incidentTime}
                </span>
              </div>
              <div className="p-3.5">
                <span className="swiss-label block">Nature of Complaint</span>
                <span className="text-sm font-bold text-[#002366] mt-1 block">
                  {entry.natureOfComplaint}
                </span>
              </div>
              <div className="p-3.5">
                <span className="swiss-label block">Location Zone</span>
                <span className="text-xs font-semibold text-[#111318] mt-1 block">
                  {entry.locationZone}
                </span>
              </div>
            </div>

            <div>
              <span className="swiss-label block mb-1">Place of Incident</span>
              <p className="text-sm font-medium text-[#111318] p-3 border border-[#D8DCE3] bg-white">
                {entry.placeOfIncident}
              </p>
            </div>

            {/* Statement of Complaint */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="swiss-label text-[#002366]">Statement of Complaint</span>
                <span className="font-mono text-[10px] text-[#525866]">
                  Encoded by: {entry.encodedBy}
                </span>
              </div>
              <div className="p-4 border border-[#D8DCE3] bg-white text-sm leading-relaxed text-[#111318] whitespace-pre-wrap min-h-[120px]">
                {entry.statementOfComplaint}
              </div>
            </div>

            {/* Attached Physical Form Scan (if uploaded) */}
            {entry.scanImageDataUrl && (
              <div className="no-print">
                <span className="swiss-label block mb-2">Attached Physical Form Scan</span>
                <div className="border border-[#D8DCE3] p-2 bg-[#F5F6F8]">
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
                <p className="mt-6 text-[11px] font-mono">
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
              <p className="text-xs text-[#525866]">
                {relatedMatches.length} other blotter entry
                {relatedMatches.length > 1 ? " entries" : ""} matched respondent{" "}
                <strong className="text-[#111318]">{entry.respondentName}</strong>:
              </p>
              <div className="divide-y divide-[#E5E7EB]">
                {relatedMatches.map(({ entry: other }) => (
                  <Link
                    key={other.id}
                    href={`/blotter/${other.id}`}
                    className="py-2.5 flex items-center justify-between gap-2 hover:bg-[#F5F6F8] px-1 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold text-[#002366]">
                        {other.entryNo}
                      </p>
                      <p className="text-[11px] text-[#525866] truncate">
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
          {entry.status !== "Voided" && (
            <form onSubmit={handleAddUpdate} className="swiss-grid-card p-5 space-y-3 border-t-4 border-t-[#1E73BE]">
              <div>
                <span className="swiss-label text-[#1E73BE]">Append-Only Case Log</span>
                <h2 className="font-display text-base font-bold text-[#111318] mt-0.5">
                  Add Update / Addendum
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#525866] mb-1">
                    Update Type
                  </label>
                  <select
                    value={updateType}
                    onChange={(e) =>
                      setUpdateType(e.target.value as CaseUpdate["updateType"])
                    }
                    className="w-full h-9 px-2.5 bg-white border border-[#D8DCE3] text-xs font-medium"
                  >
                    <option value="lupon_hearing">Lupon Hearing / Mediation Note</option>
                    <option value="status_change">Status / Triage Update</option>
                    <option value="endorsement">PNP / External Endorsement Note</option>
                    <option value="addendum">Post-Lock Narrative Addendum</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#525866] mb-1">
                    Update Case Status (Optional)
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as CaseStatus | "")}
                    className="w-full h-9 px-2.5 bg-white border border-[#D8DCE3] text-xs font-medium"
                  >
                    <option value="">Keep Current ({entry.status})</option>
                    <option value="Active">Active</option>
                    <option value="Under Mediation">Under Mediation</option>
                    <option value="Settled">Settled</option>
                    <option value="CFA Issued">CFA Issued</option>
                    <option value="Endorsed to PNP">Endorsed to PNP</option>
                    <option value="Referred External">Referred External</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#525866] mb-1">
                    Notes / Resolution Details
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Record hearing outcome, patrol dispatch note, or correction addendum..."
                    className="w-full p-2.5 bg-white border border-[#D8DCE3] text-xs leading-relaxed focus:outline-none focus:border-[#1E73BE]"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-9 bg-[#002366] hover:bg-[#1E73BE] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Append to Case Timeline
              </button>
            </form>
          )}

          {/* Case History Timeline */}
          <div className="swiss-grid-card p-5 space-y-4">
            <div className="pb-2 border-b border-[#D8DCE3] flex items-center justify-between">
              <span className="swiss-label">Case Timeline</span>
              <span className="font-mono text-[11px] text-[#525866]">
                {entry.updates.length} events
              </span>
            </div>

            <div className="space-y-4">
              {[...entry.updates].reverse().map((u) => (
                <div
                  key={u.id}
                  className="pl-3 border-l-2 border-[#1E73BE] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase text-[#002366]">
                      {u.updateType.replace("_", " ")}
                    </span>
                    <span className="font-mono text-[10px] text-[#525866] tabular-nums">
                      {u.timestamp.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-xs text-[#111318] leading-relaxed">{u.notes}</p>
                  <p className="text-[10px] text-[#525866]">By: {u.author}</p>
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
            className="relative bg-white w-full max-w-md border-t-4 border-t-[#DC2626] border border-[#D8DCE3] p-6 space-y-4 z-10"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-base font-bold text-[#111318]">
                  Approve Admin Void — {entry.entryNo}
                </h3>
                <p className="text-xs text-[#525866] mt-1">
                  Records are never permanently deleted. Voiding marks the blotter as{" "}
                  <strong>Voided</strong>, excludes it from analytics, and writes your reason to the RA 10173 Audit Log.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111318] mb-1">
                Documented Reason for Voiding <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g., Duplicate encoding of Book 2, p. 11"
                className="w-full p-2.5 border border-[#D8DCE3] text-xs focus:outline-none focus:border-[#DC2626]"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVoidModal(false)}
                className="h-9 px-4 bg-white border border-[#D8DCE3] text-xs font-bold uppercase text-[#525866]"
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
