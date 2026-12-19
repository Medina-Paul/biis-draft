"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  ScanLine,
  ShieldAlert,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ROLE_META, useBiis } from "@/components/BiisProvider";
import { StatusBadge, TrackBadge, VerificationBadge } from "@/components/StatusBadge";
import { AddressFields } from "@/components/AddressFields";
import {
  addressesNeedReview,
  composeAddress,
  emptyAddress,
  isAddressBlank,
  resolveExtractedStreet,
  toAddressParts,
  validateAddress,
  type AddressErrors,
  type AddressFormState,
} from "@/lib/address";
import { getManilaNow, isValidIsoDate, validateBlotterDates } from "@/lib/blotter-dates";
import { findPotentialMatches, nameSimilarity } from "@/lib/fuzzy-match";
import {
  ADJACENT_BARANGAYS,
  BARANGAY_INFO,
  COMPLAINT_CATEGORIES,
  MALAMIG_ZONES,
} from "@/lib/malamig-zones";
import {
  isInactiveCaseStatus,
  type CaseStatus,
  type TriageTrack,
  type VerificationStatus,
} from "@/lib/types";

// Fields filled by the simulated extraction (each gets a gold left border until verified).
const OCR_FIELD_COUNT = 20;

// Philippine mobile format required by the form: 09XX-XXX-XXXX
const PHONE_PATTERN = /^09\d{2}-\d{3}-\d{4}$/;

function FieldError({ show, message }: { show: boolean; message?: string }) {
  if (!show || !message) return null;
  return (
    <span role="alert" className="block mt-0.5 text-xs font-semibold text-[#DC2626]">
      {message}
    </span>
  );
}

export default function EncodeBlotterPage() {
  const router = useRouter();
  const { currentUser, entries, settings, addEntry, recordMatchVerification, nextEntryNumber } =
    useBiis();

  // Display only. The server sets encodedBy from the signed-in staff profile.
  const recordedByLabel = currentUser
    ? `${currentUser.fullName} · ${ROLE_META[currentUser.role].label.split(" / ")[0]}`
    : "Authorized Staff";

  // Philippine date and time (Asia/Manila), never UTC or the device's own time zone.
  // Recomputed on every render so it stays correct across midnight.
  const { date: today, time: nowTime } = getManilaNow();

  // Mode: 1:1 manual encoding vs OCR-assisted split screen
  const [ocrMode, setOcrMode] = useState(false);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string>("");
  const [scanDataUrlForOcr, setScanDataUrlForOcr] = useState<string | null>(null);
  const [scanObjectKey, setScanObjectKey] = useState<string | undefined>(undefined);
  const [scanUploading, setScanUploading] = useState(false);
  const [ocrExtracting, setOcrExtracting] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<{ kind: "info" | "warn"; text: string; url?: string } | null>(null);
  const [ocrZoom, setOcrZoom] = useState(1);
  const [ocrExtractedFlag, setOcrExtractedFlag] = useState(false);
  const [ocrVerified, setOcrVerified] = useState(false);

  // Extracted fields stay highlighted until a person confirms them against the paper form.
  const ocrPending = ocrMode && ocrExtractedFlag && !ocrVerified;
  const ocrNeedsReview = ocrPending ? OCR_FIELD_COUNT : 0;
  const verificationForSave: VerificationStatus = ocrPending
    ? "Pending Verification"
    : "Verified";
  const ocrHighlight = ocrPending ? "true" : undefined;

  // Exact 1:1 fields matching Barangay Malamig Physical Blotter Form
  const [dateFiled, setDateFiled] = useState(today);
  const [logbookRef, setLogbookRef] = useState(
    `Book 2, p. ${Math.max(1, entries.length + 1)}`
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [complainantName, setComplainantName] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("Female");
  const [civilStatus, setCivilStatus] = useState("Single");
  // Structured, controlled addresses (street / area list + house / unit + barangay and city)
  const [complainantAddr, setComplainantAddr] = useState<AddressFormState>(emptyAddress);
  const [complainantContact, setComplainantContact] = useState("");

  const [isUnidentified, setIsUnidentified] = useState(false);
  const [respondentName, setRespondentName] = useState("");
  const [respondentAddr, setRespondentAddr] = useState<AddressFormState>(emptyAddress);
  const [respondentContact, setRespondentContact] = useState("");
  const [respondentIsResident, setRespondentIsResident] = useState(true);

  const [incidentDate, setIncidentDate] = useState(today);
  // Starts empty and is filled with the current Philippine time after the page loads.
  // (A fixed 8:00 PM default would be a future time whenever the form is opened earlier in the day.)
  const [incidentTime, setIncidentTime] = useState("");
  useEffect(() => {
    setIncidentTime((prev) => prev || getManilaNow().time);
  }, []);
  const [placeAddr, setPlaceAddr] = useState<AddressFormState>(emptyAddress);
  // Controlled lists: category and zone must be picked from the dropdowns (no free text).
  const [locationZone, setLocationZone] = useState("");

  const [natureOfComplaint, setNatureOfComplaint] = useState<string>("");
  const [statementOfComplaint, setStatementOfComplaint] = useState("");

  // Digital-only triage & referral metadata
  const [triageTrack, setTriageTrack] = useState<TriageTrack>("Lupon");
  const [referredTo, setReferredTo] = useState<string>(ADJACENT_BARANGAYS[0]);

  // UI overlays
  const [showMatchDrawer, setShowMatchDrawer] = useState(false);
  const [showSimilarModal, setShowSimilarModal] = useState(false);
  const [confirmedSeparateIncident, setConfirmedSeparateIncident] = useState(false);
  const [matchPersonChoice, setMatchPersonChoice] = useState<"same_person" | "different_person">(
    "same_person"
  );
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Rule #1 Jurisdiction evaluation
  const withinJurisdiction = isUnidentified ? true : respondentIsResident;

  // Live fuzzy match engine (respondent name)
  const potentialMatches = useMemo(() => {
    if (isUnidentified) return [];
    return findPotentialMatches(
      respondentName,
      entries.filter((e) => !isInactiveCaseStatus(e.status)),
      0.38
    );
  }, [respondentName, isUnidentified, entries]);

  const pendingMatchesCount = potentialMatches.filter((m) =>
    ["Pending", "Referred"].includes(m.entry.status)
  ).length;

  // Same-incident detection against open/pending records (prevents duplicate blotters)
  const sameIncidentMatches = useMemo(() => {
    const openEntries = entries.filter(
      (e) =>
        !isInactiveCaseStatus(e.status) &&
        (["Pending", "Referred"].includes(e.status) ||
          e.verificationStatus === "Pending Verification")
    );
    const results: Array<{ entry: (typeof openEntries)[number]; reasons: string[] }> = [];
    for (const e of openEntries) {
      const reasons: string[] = [];
      if (
        !isUnidentified &&
        respondentName.trim().length >= 3 &&
        !e.isUnidentified &&
        nameSimilarity(respondentName, e.respondentName) >= 0.55
      ) {
        reasons.push("Same respondent");
      }
      if (
        complainantName.trim().length >= 3 &&
        nameSimilarity(complainantName, e.complainantName) >= 0.55
      ) {
        reasons.push("Same complainant");
      }
      if (incidentDate && e.incidentDate === incidentDate) {
        if (natureOfComplaint && e.natureOfComplaint === natureOfComplaint) {
          reasons.push("Same date & complaint");
        } else if (locationZone && e.locationZone === locationZone) {
          reasons.push("Same date & area");
        }
      }
      if (reasons.length > 0) {
        results.push({ entry: e, reasons });
      }
    }
    return results.slice(0, 4);
  }, [entries, isUnidentified, respondentName, complainantName, incidentDate, natureOfComplaint, locationZone]);

  const handleToggleUnidentified = (checked: boolean) => {
    setIsUnidentified(checked);
    if (checked) {
      setRespondentName("UNKNOWN");
      setRespondentAddr(emptyAddress());
      setRespondentContact("");
      setRespondentIsResident(false);
      setTriageTrack("Police");
      setReferredTo("Police");
    } else {
      setRespondentName("");
      setRespondentIsResident(true);
      setTriageTrack("Lupon");
    }
  };

  const handleResidencyChange = (isResident: boolean) => {
    setRespondentIsResident(isResident);
    if (!isResident && !isUnidentified) {
      setTriageTrack("External Referral");
    } else if (isResident && triageTrack === "External Referral") {
      setTriageTrack("Lupon");
    }
  };

  const handleScanUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrNotice(null);
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== "string") return;
      const dataUrl = reader.result;
      setScanPreviewUrl(dataUrl);
      setScanDataUrlForOcr(dataUrl);
      setScanUploading(true);
      try {
        const res = await fetch("/api/uploads/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageDataUrl: dataUrl, filename: file.name }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          setScanObjectKey(data.key);
          setScanPreviewUrl(data.presignedUrl || dataUrl);
          setOcrNotice({
            kind: "info",
            text: `Uploaded scan to Neon Object Storage (${data.key}). Ready for AI OCR extraction.`,
          });
        } else {
          setOcrNotice({
            kind: "warn",
            text: data.error || "Local preview loaded; cloud upload skipped.",
          });
        }
      } catch {
        setOcrNotice({
          kind: "warn",
          text: "Local preview loaded; could not reach Neon Object Storage.",
        });
      } finally {
        setScanUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const downscaleImageForOcr = (dataUrl: string, maxDim = 1600): Promise<string> =>
    new Promise((resolve) => {
      const img = new window.Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(dataUrl);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });

  const handleRealOcrExtraction = async () => {
    if (!scanDataUrlForOcr) {
      setOcrNotice({ kind: "warn", text: "Upload a photo of the blotter form first." });
      return;
    }
    setOcrExtracting(true);
    setOcrNotice(null);
    try {
      const optimizedImage = await downscaleImageForOcr(scanDataUrlForOcr);
      const res = await fetch("/api/ocr/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl: optimizedImage }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setOcrNotice({
          kind: "warn",
          text: data.error || "AI OCR extraction failed.",
          url: data.recoveryUrl,
        });
        return;
      }
      const d = data.draft || {};
      if (d.logbookRef) setLogbookRef(d.logbookRef);
      if (d.dateFiled) setDateFiled(d.dateFiled);
      if (d.complainantName) setComplainantName(d.complainantName);
      if (d.age) setAge(String(d.age));
      if (d.sex) setSex(d.sex);
      if (d.civilStatus) setCivilStatus(d.civilStatus);
      if (d.complainantStreet || d.complainantHouseUnit) {
        setComplainantAddr(
          resolveExtractedStreet(d.complainantStreet || "", d.complainantHouseUnit || "")
        );
      }
      if (d.complainantContact) setComplainantContact(d.complainantContact);
      if (d.respondentName) {
        setIsUnidentified(d.respondentName.toUpperCase() === "UNKNOWN");
        setRespondentName(d.respondentName);
      }
      if (d.respondentStreet || d.respondentHouseUnit) {
        setRespondentAddr(
          resolveExtractedStreet(d.respondentStreet || "", d.respondentHouseUnit || "")
        );
      }
      if (d.respondentContact) setRespondentContact(d.respondentContact);
      if (d.incidentDate) setIncidentDate(d.incidentDate);
      if (d.incidentTime) setIncidentTime(d.incidentTime);
      if (d.placeStreet || d.placeHouseUnit) {
        setPlaceAddr(resolveExtractedStreet(d.placeStreet || "", d.placeHouseUnit || ""));
      }
      if (d.locationZone && MALAMIG_ZONES.some((z) => z.name === d.locationZone)) {
        setLocationZone(d.locationZone);
      }
      if (
        d.natureOfComplaint &&
        (COMPLAINT_CATEGORIES as readonly string[]).includes(d.natureOfComplaint)
      ) {
        setNatureOfComplaint(d.natureOfComplaint);
      }
      if (d.statementOfComplaint) setStatementOfComplaint(d.statementOfComplaint);
      setOcrExtractedFlag(true);
      setOcrVerified(false);
      // Extracted dates are checked like typed ones. They are kept as read (never changed)
      // and flagged under the field so a person can correct them against the paper form.
      const extractedDateProblems = Object.values(
        validateBlotterDates({
          dateFiled: d.dateFiled || dateFiled,
          incidentDate: d.incidentDate || incidentDate,
          incidentTime: d.incidentTime || incidentTime,
        })
      );
      if (extractedDateProblems.length > 0) {
        setOcrNotice({
          kind: "warn",
          text: `Extracted draft via AI Vision OCR (${data.model}). Check the dates against the scan: ${extractedDateProblems.join(
            " "
          )} The extracted values were kept so you can correct them.`,
        });
      } else {
        setOcrNotice({
          kind: "info",
          text: `Extracted draft via AI Vision OCR (${data.model}). Please verify every field against the scan.`,
        });
      }
    } catch {
      setOcrNotice({ kind: "warn", text: "Could not reach AI OCR endpoint." });
    } finally {
      setOcrExtracting(false);
    }
  };

  // Duplicate physical logbook reference check (prevents re-encoding the same page)
  const duplicateLogbookEntry = useMemo(() => {
    const cleanRef = logbookRef.trim().toLowerCase();
    if (!cleanRef) return null;
    return (
      entries.find(
        (e) => e.status !== "Voided" && e.logbookRef.trim().toLowerCase() === cleanRef
      ) ?? null
    );
  }, [entries, logbookRef]);

  const finalNature = natureOfComplaint;

  // Structured addresses -> parts (stored separately) and composed strings (display, print, CSV)
  const respondentAddrBlank = isUnidentified || isAddressBlank(respondentAddr);
  const complainantParts = toAddressParts(complainantAddr);
  const respondentParts = respondentAddrBlank ? undefined : toAddressParts(respondentAddr);
  const placeParts = toAddressParts(placeAddr);
  const complainantAddress = composeAddress(complainantParts);
  const respondentAddress = respondentParts ? composeAddress(respondentParts) : "";
  const placeOfIncident = composeAddress(placeParts);
  const addressNeedsReview = addressesNeedReview(complainantParts, respondentParts, placeParts);

  const complainantAddrErrors = validateAddress(complainantAddr);
  const respondentAddrErrors = respondentAddrBlank ? {} : validateAddress(respondentAddr);
  const placeAddrErrors = validateAddress(placeAddr);

  // Inline validation (shown after the first review attempt)
  const errors: Record<string, string> = {};
  // Date and time rules (Philippine time), shared with the server.
  const dateErrors = validateBlotterDates({ dateFiled, incidentDate, incidentTime });
  if (dateErrors.dateFiled) errors.dateFiled = dateErrors.dateFiled;
  if (duplicateLogbookEntry) {
    errors.logbookRef = `Already used by ${duplicateLogbookEntry.entryNo}. Check page number.`;
  }
  if (dateErrors.incidentDate) errors.incidentDate = dateErrors.incidentDate;
  if (dateErrors.incidentTime) errors.incidentTime = dateErrors.incidentTime;
  if (!complainantName.trim()) errors.complainantName = "Complainant's full name is required.";
  if (complainantContact.trim() && !PHONE_PATTERN.test(complainantContact.trim()))
    errors.complainantContact = "Use the format 09XX-XXX-XXXX.";
  if (!isUnidentified && !respondentName.trim())
    errors.respondentName =
      "Respondent's full name is required, or mark the respondent as Unidentified.";
  if (!isUnidentified && respondentContact.trim() && !PHONE_PATTERN.test(respondentContact.trim()))
    errors.respondentContact = "Use the format 09XX-XXX-XXXX.";
  for (const [prefix, addrErrors] of [
    ["complainant", complainantAddrErrors],
    ["respondent", respondentAddrErrors],
    ["place", placeAddrErrors],
  ] as [string, AddressErrors][]) {
    for (const [key, message] of Object.entries(addrErrors)) {
      if (message) errors[`${prefix}_${key}`] = message;
    }
  }
  if (!natureOfComplaint) errors.natureOfComplaint = "Select a complaint category from the list.";
  else if (!(COMPLAINT_CATEGORIES as readonly string[]).includes(natureOfComplaint))
    errors.natureOfComplaint = "Category must be one of the listed values.";
  if (withinJurisdiction) {
    if (!locationZone) errors.locationZone = "Select a location zone from the list.";
    else if (!MALAMIG_ZONES.some((z) => z.name === locationZone && z.type !== "outside"))
      errors.locationZone = "Zone must be one of the listed values.";
  }
  if (!statementOfComplaint.trim())
    errors.statementOfComplaint = "Statement of complaint is required.";

  const derivedStatus: CaseStatus =
    triageTrack === "Police" || triageTrack === "PNP Endorsement" || triageTrack === "External Referral"
      ? "Referred"
      : "Pending";

  const derivedReferredTo: string | undefined =
    triageTrack === "External Referral"
      ? referredTo
      : triageTrack === "Police" || triageTrack === "PNP Endorsement"
      ? "Police"
      : triageTrack;

  const handleOpenReview = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    // Re-check against the clock right now (the page may have been open for a while).
    const freshDateErrors = validateBlotterDates({ dateFiled, incidentDate, incidentTime });
    const freshDateProblems = Object.keys(freshDateErrors).filter(
      (key) => !(key in errors)
    ).length;
    const problemCount = Object.keys(errors).length + freshDateProblems;
    if (problemCount > 0) {
      setValidationError(
        `Please correct the ${problemCount} field${problemCount === 1 ? "" : "s"} marked in red before review.`
      );
      return;
    }
    setValidationError(null);
    if (sameIncidentMatches.length > 0) {
      setConfirmedSeparateIncident(false);
      setShowSimilarModal(true);
      return;
    }
    setShowReviewModal(true);
  };

  const handleConfirmSave = async () => {
    if (saving) return;
    // Final check against the clock right now, before anything is sent.
    const finalDateErrors = validateBlotterDates({ dateFiled, incidentDate, incidentTime });
    const finalDateMessage =
      finalDateErrors.dateFiled ?? finalDateErrors.incidentDate ?? finalDateErrors.incidentTime;
    if (finalDateMessage) {
      // The field messages appear under the inputs on the next render.
      setSubmitted(true);
      setValidationError(finalDateMessage);
      setShowReviewModal(false);
      return;
    }
    setSaving(true);
    setSaveError(null);
    let serverDateMessage: string | null = null;
    try {
      const created = await addEntry({
        logbookRef,
        dateFiled,
        complainantName,
        age: age ? Number.parseInt(age, 10) || null : null,
        sex,
        civilStatus,
        complainantAddress,
        complainantAddressParts: complainantParts,
        complainantContact,
        respondentName: isUnidentified ? "UNKNOWN" : respondentName,
        isUnidentified,
        respondentAddress,
        respondentAddressParts: respondentParts,
        respondentContact,
        respondentIsResident,
        incidentDate,
        incidentTime,
        placeOfIncident,
        placeOfIncidentParts: placeParts,
        locationZone: withinJurisdiction ? locationZone : "Outside Barangay Malamig",
        natureOfComplaint: finalNature,
        statementOfComplaint,
        withinJurisdiction,
        triageTrack,
        status: "Draft",
        saveAsDraft: true,
        referredTo: derivedReferredTo,
        sourceMode: ocrMode && ocrExtractedFlag ? "ocr_assisted" : "manual",
        scanImageDataUrl: scanObjectKey ? undefined : (scanPreviewUrl || undefined),
        scanObjectKey,
        verificationStatus: verificationForSave,
      }, {
        onDateError: (message) => {
          serverDateMessage = message;
        },
      });
      if (!created) {
        setSaveError(
          serverDateMessage ??
            "Could not save blotter record. Verify your connection and permissions, then retry."
        );
        return;
      }
      setShowReviewModal(false);
      router.push(`/blotter/${created.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* Top Mode Banner */}
      <section className="swiss-grid-card w-full p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xl font-bold text-brand-navy">
            Encode Blotter
          </h1>
          <span className="tabular-nums text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-brand-navy">
            {nextEntryNumber}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setOcrMode(false)}
            className={`h-9 px-3.5 rounded-md text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors ${
              !ocrMode
                ? "bg-brand-navy text-white border-brand-navy"
                : "bg-white text-brand-muted border-brand-rule hover:text-brand-navy"
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Manual Entry
          </button>

          {settings.ocrEnabled ? (
            <button
              type="button"
              onClick={() => setOcrMode(true)}
              className={`h-9 px-3.5 rounded-md text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors ${
                ocrMode
                  ? "bg-brand-royal text-white border-brand-royal"
                  : "bg-white text-brand-royal border-brand-royal hover:bg-brand-gray"
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              Scan Form (OCR)
            </button>
          ) : (
            <span className="h-9 px-3 rounded-md text-xs bg-brand-gray text-brand-muted border border-brand-rule inline-flex items-center">
              OCR Off
            </span>
          )}
        </div>
      </section>

      {/* Main Layout: Split Screen in OCR Mode, Single Structured Grid in Manual Mode */}
      <div className={`grid gap-6 ${ocrMode ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1"}`}>
        {/* Left Column: OCR Physical Form Scan Viewer */}
        {ocrMode && (
          <aside className="lg:col-span-5 swiss-grid-card p-5 flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start border-t-4 border-t-brand-royal">
            <div className="flex items-center justify-between pb-3 border-b border-brand-rule">
              <h2 className="font-display text-base font-bold text-brand-navy">
                Blotter Scan Viewer
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setOcrZoom((z) => Math.max(0.75, z - 0.25))}
                  className="p-1.5 border border-brand-rule hover:bg-brand-gray"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="tabular-nums text-[11px] px-1.5">
                  {Math.round(ocrZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setOcrZoom((z) => Math.min(2.25, z + 0.25))}
                  className="p-1.5 border border-brand-rule hover:bg-brand-gray"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="cursor-pointer h-9 px-3 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                {scanUploading ? "Uploading..." : "Upload Photo"}
                <input
                  type="file"
                  accept="image/*"
                  disabled={scanUploading}
                  onChange={handleScanUpload}
                  className="hidden"
                />
              </label>

              {scanDataUrlForOcr && (
                <button
                  type="button"
                  disabled={ocrExtracting}
                  onClick={handleRealOcrExtraction}
                  className="h-9 px-3 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  {ocrExtracting ? "Extracting..." : "Extract with AI OCR"}
                </button>
              )}
            </div>

            {ocrNotice && (
              <div
                className={`p-3 text-xs border ${
                  ocrNotice.kind === "warn"
                    ? "bg-[#FEF6E7] border-[#D97706] text-[#92400E]"
                    : "bg-[#F0FDF4] border-[#16A34A] text-[#15803D]"
                }`}
              >
                <p>{ocrNotice.text}</p>
                {ocrNotice.url && (
                  <a
                    href={ocrNotice.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-bold mt-1 inline-block"
                  >
                    Open Neon Billing to add AI Gateway credits
                  </a>
                )}
              </div>
            )}

            {/* Image Preview Box */}
            <div className="border border-brand-rule bg-brand-gray h-[420px] overflow-auto flex items-center justify-center p-3">
              {scanPreviewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={scanPreviewUrl}
                  alt="Uploaded handwritten Barangay Malamig Blotter Form"
                  style={{ transform: `scale(${ocrZoom})`, transformOrigin: "top center" }}
                  className="max-w-full transition-transform"
                />
              ) : (
                <div className="text-center space-y-2 p-4">
                  <ScanLine className="w-8 h-8 text-brand-royal mx-auto" />
                  <p className="text-sm font-semibold text-brand-navy">
                    Upload a photo of the blotter form
                  </p>
                </div>
              )}
            </div>

            {ocrExtractedFlag && (
              <div className="p-3.5 bg-[#FEF6E7] border border-[#D97706] space-y-2">
                <p className="text-xs font-bold text-[#92400E] uppercase tracking-wider">
                  Draft Extracted — Mandatory Personnel Check
                </p>
                <p className="text-xs font-bold text-brand-navy tabular-nums">
                  Needs review: {ocrNeedsReview} extracted fields
                  {ocrNeedsReview > 0 ? " (gold left border)" : " (all verified)"}
                </p>
                <p className="text-xs text-[#78350F] leading-relaxed">
                  Handwritten fields (names, dates, narrative) may contain OCR errors. Compare every field on the right against the physical sheet before checking below.
                </p>
                <label className="flex items-start gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ocrVerified}
                    onChange={(e) => setOcrVerified(e.target.checked)}
                    className="mt-0.5 accent-brand-navy"
                  />
                  <span className="text-xs font-semibold text-brand-navy">
                    I have verified all extracted fields against the physical handwritten Blotter Form.
                  </span>
                </label>
                <p className="text-[11px] text-[#78350F] leading-relaxed">
                  If left unchecked, the record is saved as Pending Verification and is excluded from dashboards until a Desk Officer or the Captain verifies it.
                </p>
              </div>
            )}
          </aside>
        )}

        {/* Right / Main Column: 1:1 Physical Blotter Form */}
        <form
          noValidate
          onSubmit={handleOpenReview}
          className={`${ocrMode ? "lg:col-span-7" : "w-full"} min-w-0 space-y-5`}
        >
          {/* Physical Form Header Strip Mirror */}
          <div className="swiss-grid-card w-full overflow-hidden">
            <div className="bg-brand-navy text-white px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="tabular-nums text-[10px] uppercase tracking-[0.2em] text-brand-gold">
                  {BARANGAY_INFO.name} · {BARANGAY_INFO.city}
                </p>
                <h2 className="font-display text-lg font-extrabold tracking-wide uppercase">
                  BLOTTER FORM (DIGITAL MIRROR)
                </h2>
              </div>
              <div className="flex items-center gap-3 tabular-nums text-xs">
                <span className="px-2.5 py-1 bg-white/10 border border-white/25">
                  ID: {nextEntryNumber}
                </span>
              </div>
            </div>

            <div className="p-6 space-y-8">
              {/* Recorded by (read-only; the server stores the signed-in staff as encodedBy) */}
              <div>
                <span className="swiss-label block mb-1.5">Recorded by</span>
                <div
                  aria-label="Recorded by"
                  className="w-full min-h-10 px-3 py-2 bg-brand-gray border border-brand-rule text-sm font-bold text-brand-navy flex items-center"
                >
                  {recordedByLabel}
                </div>
              </div>

              {/* SECTION 01: Date & Physical Logbook Reference */}
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-brand-rule mb-4">
                  <span className="swiss-label text-brand-navy">01 · Filing Date & Logbook Cross-Reference</span>
                  <span className="tabular-nums text-[10px] text-brand-muted">Required</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Date <span className="text-[#DC2626]">*</span>
                      <FieldError show={submitted || dateFiled !== ""} message={errors.dateFiled} />
                    </label>
                    <input
                      type="date"
                      required
                      max={today}
                      aria-invalid={errors.dateFiled ? true : undefined}
                      value={dateFiled}
                      onChange={(e) => setDateFiled(e.target.value)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm tabular-nums focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Physical Logbook Reference (Book / Page No.)
                      <FieldError show={submitted} message={errors.logbookRef} />
                    </label>
                    <input
                      type="text"
                      value={logbookRef}
                      onChange={(e) => setLogbookRef(e.target.value)}
                      placeholder="e.g., Book 2, p. 16"
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm tabular-nums focus:outline-none"
                    />
                    {duplicateLogbookEntry && (
                      <p className="text-[11px] font-semibold text-amber-800 mt-1">
                        Already used by{" "}
                        <Link
                          href={`/blotter/${duplicateLogbookEntry.id}`}
                          className="underline text-brand-royal"
                        >
                          {duplicateLogbookEntry.entryNo}
                        </Link>
                        . Double-check the logbook page number.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* SECTION 02: Complainant Details */}
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-brand-rule mb-4">
                  <span className="swiss-label text-brand-navy">02 · Complainant Details</span>
                  <span className="tabular-nums text-[10px] text-brand-muted">Mirrors top block of paper form</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-12">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Complainant&apos;s Full Name{" "}
                      <span className="font-normal text-brand-muted">(Pangalan ng Nagrereklamo)</span>{" "}
                      <span className="text-[#DC2626]">*</span>
                      <FieldError show={submitted} message={errors.complainantName} />
                    </label>
                    <input
                      type="text"
                      required
                      value={complainantName}
                      onChange={(e) => setComplainantName(e.target.value)}
                      data-ocr={ocrHighlight}
                      placeholder="Last Name, First Name or Full Name as written on form"
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Age
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      data-ocr={ocrHighlight}
                      placeholder="e.g., 32"
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm tabular-nums focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Sex
                    </label>
                    <select
                      value={sex}
                      onChange={(e) => setSex(e.target.value)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm focus:outline-none"
                    >
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Not Specified">Not Specified</option>
                    </select>
                  </div>

                  <div className="sm:col-span-5">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Civil Status
                    </label>
                    <select
                      value={civilStatus}
                      onChange={(e) => setCivilStatus(e.target.value)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm focus:outline-none"
                    >
                      <option value="Single">Single</option>
                      <option value="Married">Married</option>
                      <option value="Widowed">Widowed</option>
                      <option value="Separated">Separated</option>
                      <option value="Live-in">Live-in</option>
                    </select>
                  </div>

                  <div className="sm:col-span-12">
                    <AddressFields
                      idPrefix="complainant"
                      legend="Address"
                      required
                      value={complainantAddr}
                      onChange={setComplainantAddr}
                      errors={submitted ? complainantAddrErrors : {}}
                      ocrHighlight={ocrHighlight}
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Contact No.
                      <FieldError show={submitted} message={errors.complainantContact} />
                    </label>
                    <input
                      type="text"
                      value={complainantContact}
                      onChange={(e) => setComplainantContact(e.target.value)}
                      data-ocr={ocrHighlight}
                      placeholder="09XX-XXX-XXXX"
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 03: Respondent Details + Auto-Flag + Rule #1 Jurisdiction Gate */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-brand-rule mb-4">
                  <span className="swiss-label text-brand-navy">03 · Respondent Details & Jurisdiction Check</span>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-[#9B1C48]">
                    <input
                      type="checkbox"
                      checked={isUnidentified}
                      onChange={(e) => handleToggleUnidentified(e.target.checked)}
                      className="accent-[#C24470]"
                    />
                    Mark as Unknown Person (Hindi Kilala — PNP Track)
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-12">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Respondent&apos;s Full Name{" "}
                      <span className="font-normal text-brand-muted">(Pangalan ng Inirereklamo)</span>{" "}
                      <span className="text-[#DC2626]">*</span>
                      <FieldError show={submitted} message={errors.respondentName} />
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isUnidentified}
                      value={respondentName}
                      onChange={(e) => setRespondentName(e.target.value)}
                      data-ocr={ocrHighlight}
                      placeholder="Enter respondent's full name"
                      className="w-full h-10 px-3 bg-white disabled:bg-brand-gray disabled:text-[#9B1C48] disabled:tabular-nums disabled:font-bold border border-brand-rule focus:border-brand-royal text-sm focus:outline-none"
                    />
                  </div>

                  {/* LIVE AUTO-FLAGGING POTENTIAL MATCH BANNER */}
                  {potentialMatches.length > 0 && (
                    <div className="sm:col-span-12 p-4 bg-[#FEF2F2] border-2 border-[#DC2626] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-extrabold uppercase tracking-wider text-[#991B1B]">
                            Potential Repeat Match Detected — {potentialMatches.length} Prior Record
                            {potentialMatches.length > 1 ? "s" : ""}
                            {pendingMatchesCount > 0
                              ? ` (${pendingMatchesCount} Pending/Active)`
                              : ""}
                          </p>
                          <p className="text-xs text-[#7F1D1D] mt-0.5">
                            Matched by similar name against existing Barangay Malamig blotter history. For desk officer verification only (no automatic merging).
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowMatchDrawer(true)}
                        className="h-9 px-3.5 bg-[#DC2626] hover:bg-[#991B1B] text-white text-xs font-bold uppercase tracking-wider shrink-0 inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Inspect History
                      </button>
                    </div>
                  )}

                  <div className="sm:col-span-12">
                    <AddressFields
                      idPrefix="respondent"
                      legend="Address (if known)"
                      value={respondentAddr}
                      onChange={setRespondentAddr}
                      errors={submitted ? respondentAddrErrors : {}}
                      disabled={isUnidentified}
                      ocrHighlight={ocrHighlight}
                    />
                    {!isUnidentified && (
                      <p className="mt-1.5 text-[11px] text-brand-muted">
                        Leave every part blank if the address is unknown.
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Contact No. (if known)
                      <FieldError show={submitted} message={errors.respondentContact} />
                    </label>
                    <input
                      type="text"
                      disabled={isUnidentified}
                      value={respondentContact}
                      onChange={(e) => setRespondentContact(e.target.value)}
                      data-ocr={ocrHighlight}
                      placeholder="Optional"
                      className="w-full h-10 px-3 bg-white disabled:bg-brand-gray border border-brand-rule focus:border-brand-royal text-sm tabular-nums focus:outline-none"
                    />
                  </div>

                  {/* RULE #1: Respondent Residency Venue Check */}
                  {!isUnidentified && (
                    <div className="sm:col-span-12 p-4 bg-brand-gray border border-brand-rule">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider text-brand-navy">
                            Blottering Venue Rule · Is the Respondent a Barangay Malamig Resident?
                          </p>
                          <p className="text-[11px] text-brand-muted mt-0.5">
                            Under Katarungang Pambarangay rules, non-resident respondents must be referred to their home barangay.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleResidencyChange(true)}
                            className={`h-8 px-3 text-xs font-bold uppercase tracking-wider border ${
                              respondentIsResident
                                ? "bg-brand-navy text-white border-brand-navy"
                                : "bg-white text-brand-muted border-brand-rule"
                            }`}
                          >
                            Yes — Resident
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResidencyChange(false)}
                            className={`h-8 px-3 text-xs font-bold uppercase tracking-wider border ${
                              !respondentIsResident
                                ? "bg-[#C24470] text-white border-[#C24470]"
                                : "bg-white text-brand-muted border-brand-rule"
                            }`}
                          >
                            No — Non-Resident
                          </button>
                        </div>
                      </div>

                      {!respondentIsResident && (
                        <div className="mt-3 pt-3 border-t border-brand-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FCECF2] p-3 border border-[#C24470]">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-[#9B1C48] shrink-0 mt-0.5" />
                            <p className="text-xs text-[#9B1C48] font-medium">
                              Outside Barangay Malamig Lupon venue. Automatically routed to{" "}
                              <strong>External Referral</strong> for referral slip printing.
                            </p>
                          </div>
                          <select
                            aria-label="Referred Barangay"
                            value={referredTo}
                            onChange={(e) => setReferredTo(e.target.value)}
                            className="h-9 px-2.5 bg-white border border-[#C24470] text-xs font-bold text-brand-navy shrink-0"
                          >
                            {ADJACENT_BARANGAYS.map((b) => (
                              <option key={b} value={b}>
                                Refer to: {b}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* SECTION 04: Incident Details */}
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-brand-rule mb-4">
                  <span className="swiss-label text-brand-navy">04 · Incident Date, Time & Location</span>
                  <span className="tabular-nums text-[10px] text-brand-muted">Zone maps directly to Heatmap</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Date of Incident{" "}
                      <span className="font-normal text-brand-muted">(Petsa)</span>{" "}
                      <span className="text-[#DC2626]">*</span>
                      <FieldError show={submitted || incidentDate !== ""} message={errors.incidentDate} />
                    </label>
                    <input
                      type="date"
                      required
                      max={isValidIsoDate(dateFiled) && dateFiled < today ? dateFiled : today}
                      aria-invalid={errors.incidentDate ? true : undefined}
                      value={incidentDate}
                      onChange={(e) => setIncidentDate(e.target.value)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm tabular-nums focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Time <span className="font-normal text-brand-muted">(Oras)</span>{" "}
                      <span className="text-[#DC2626]">*</span>
                      <FieldError show={submitted || incidentTime !== ""} message={errors.incidentTime} />
                    </label>
                    <input
                      type="time"
                      required
                      max={incidentDate === today ? nowTime : undefined}
                      aria-invalid={errors.incidentTime ? true : undefined}
                      value={incidentTime}
                      onChange={(e) => setIncidentTime(e.target.value)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm tabular-nums focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Barangay Malamig Area / Zone (For Heatmap)
                      <FieldError show={submitted} message={errors.locationZone} />
                    </label>
                    <select
                      disabled={!withinJurisdiction}
                      value={withinJurisdiction ? locationZone : "Outside Barangay Malamig"}
                      onChange={(e) => setLocationZone(e.target.value)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white disabled:bg-brand-gray border border-brand-rule focus:border-brand-royal text-sm focus:outline-none"
                    >
                      {withinJurisdiction && (
                        <option value="" disabled>
                          Select a zone...
                        </option>
                      )}
                      {MALAMIG_ZONES.filter((z) =>
                        withinJurisdiction ? z.type !== "outside" : true
                      ).map((z) => (
                        <option key={z.id} value={z.name}>
                          {z.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-12">
                    <AddressFields
                      idPrefix="place"
                      legend="Place of Incident (as written on the form)"
                      houseLabel="House / Unit / Building / Landmark"
                      required
                      value={placeAddr}
                      onChange={setPlaceAddr}
                      errors={submitted ? placeAddrErrors : {}}
                      ocrHighlight={ocrHighlight}
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 05: Nature & Statement of Complaint */}
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-brand-rule mb-4">
                  <span className="swiss-label text-brand-navy">05 · Nature & Statement of Complaint</span>
                  <span className="tabular-nums text-[10px] text-brand-muted">No audio/voice recording</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Nature of Complaint{" "}
                      <span className="font-normal text-brand-muted">(Uri ng Reklamo)</span>{" "}
                      <span className="text-[#DC2626]">*</span>
                      <FieldError show={submitted} message={errors.natureOfComplaint} />
                    </label>
                    <select
                      value={natureOfComplaint}
                      onChange={(e) => setNatureOfComplaint(e.target.value)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white border border-brand-rule focus:border-brand-royal text-sm focus:outline-none"
                    >
                      <option value="" disabled>
                        Select a category...
                      </option>
                      {COMPLAINT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-6">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Referred To / Handled By
                    </label>
                    <select
                      disabled={!withinJurisdiction}
                      value={triageTrack}
                      onChange={(e) => setTriageTrack(e.target.value as TriageTrack)}
                      data-ocr={ocrHighlight}
                      className="w-full h-10 px-3 bg-white disabled:bg-brand-gray border border-brand-rule focus:border-brand-royal text-sm font-medium focus:outline-none"
                    >
                      <option value="Lupon">Lupon (Katarungang Pambarangay)</option>
                      <option value="Bantay Bayan">Bantay Bayan (Immediate / Minor)</option>
                      <option value="Police">Police / PNP (Severe / Unknown)</option>
                      <option value="External Referral">External Referral (Non-Resident)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-12">
                    <label className="block text-xs font-bold text-brand-navy mb-1.5">
                      Statement of Complaint{" "}
                      <span className="font-normal text-brand-muted">(Salaysay)</span>{" "}
                      <span className="text-[#DC2626]">*</span>
                      <FieldError show={submitted} message={errors.statementOfComplaint} />
                    </label>
                    <textarea
                      required
                      rows={6}
                      value={statementOfComplaint}
                      onChange={(e) => setStatementOfComplaint(e.target.value)}
                      data-ocr={ocrHighlight}
                      placeholder="Transcribe the complainant's statement accurately as written on the physical Barangay Malamig Blotter Form..."
                      className="w-full p-3 bg-white border border-brand-rule focus:border-brand-royal text-sm leading-relaxed focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {sameIncidentMatches.length > 0 && (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-amber-900">
                      Possible same incident found in an open record
                    </p>
                    <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                      If this is follow-up information for an existing pending/active incident (e.g.,
                      plate number or new witness detail), open that record to add{" "}
                      <strong>Supplementary Info</strong> instead of creating a new blotter.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {sameIncidentMatches.map(({ entry: match, reasons }) => (
                      <div
                        key={match.id}
                        className="p-3 rounded-md bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-brand-navy tabular-nums">
                              {match.entryNo}
                            </span>
                            <span className="text-brand-muted">{match.incidentDate}</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                              {reasons.join(" · ")}
                            </span>
                          </div>
                          <p className="text-xs text-brand-navy mt-1 truncate">
                            {match.complainantName} vs. {match.respondentName} —{" "}
                            <span className="text-brand-muted">{match.natureOfComplaint}</span>
                          </p>
                        </div>
                        <Link
                          href={`/blotter/${match.id}?tab=supplementary`}
                          className="shrink-0 h-8 px-3 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors"
                        >
                          Yes, same incident — Add Info
                        </Link>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {validationError && (
                <div className="p-3.5 bg-[#FEF2F2] border border-[#DC2626] text-xs font-semibold text-[#991B1B]">
                  {validationError}
                </div>
              )}

              {/* Form Footer Actions */}
              <div className="pt-4 border-t border-brand-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-brand-muted">
                  Clicking review opens a pre-save check before assigning{" "}
                  <span className="tabular-nums font-bold text-brand-navy">{nextEntryNumber}</span>.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    href="/blotter"
                    className="h-10 px-4 bg-white hover:bg-brand-gray border border-brand-rule text-xs font-bold uppercase tracking-wider text-brand-muted inline-flex items-center whitespace-nowrap"
                  >
                    Cancel
                  </Link>
                  <button
                    type="submit"
                    className="h-10 px-5 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Review &amp; Save Entry
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* SLIDE-OVER DRAWER: Potential Repeat-Offender Matches */}
      {showMatchDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Matching prior blotter records"
          className="fixed inset-0 z-50 flex justify-end"
        >
          <div
            className="absolute inset-0 bg-black/45"
            onClick={() => setShowMatchDrawer(false)}
          />
          <div className="relative w-full max-w-xl bg-white h-full border-l-4 border-l-[#DC2626] flex flex-col z-10">
            <div className="px-6 py-4 bg-brand-navy text-white flex items-center justify-between">
              <div>
                <p className="tabular-nums text-[10px] uppercase tracking-widest text-brand-gold">
                  Matching Prior Records
                </p>
                <h3 className="font-display text-base font-bold">
                  Records Matching &quot;{respondentName}&quot;
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close matching records drawer"
                onClick={() => setShowMatchDrawer(false)}
                className="p-1 text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-3">
              <p className="text-xs text-brand-muted bg-brand-gray p-3 border border-brand-rule">
                These records have similar name spellings to the typed respondent. Staff verify identity manually; the system never merges or deletes prior entries.
              </p>

              {potentialMatches.map(({ entry, score, matchedField }) => (
                <div
                  key={entry.id}
                  className="p-4 border border-brand-rule bg-white space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="tabular-nums text-xs font-bold text-brand-navy">
                      {entry.entryNo} · {entry.logbookRef}
                    </span>
                    <span
                      title={`${Math.round(score * 100)}% name similarity`}
                      className="tabular-nums text-[10px] font-bold px-2 py-0.5 bg-[#FEF2F2] text-[#991B1B] border border-[#DC2626]"
                    >
                      SIMILAR NAME ({matchedField.toUpperCase()})
                    </span>
                  </div>
                  <div className="text-sm font-bold text-brand-navy">
                    Respondent: {entry.respondentName}
                  </div>
                  <div className="text-xs text-brand-muted">
                    {entry.dateFiled} · {entry.natureOfComplaint} · {entry.locationZone}
                  </div>
                  <p className="text-xs text-brand-navy line-clamp-2 bg-brand-gray p-2 border border-brand-rule">
                    {entry.statementOfComplaint}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1.5">
                      <TrackBadge track={entry.triageTrack} />
                      <StatusBadge status={entry.status} />
                    </div>
                    <Link
                      href={`/blotter/${entry.id}`}
                      target="_blank"
                      className="tabular-nums text-xs font-bold text-brand-royal hover:underline"
                    >
                      Open Record ↗
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* POTENTIAL SIMILAR CASE CONFIRMATION MODAL */}
      {showSimilarModal && sameIncidentMatches.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Possible same incident confirmation"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => setShowSimilarModal(false)}
          />
          <div className="relative bg-white w-full max-w-2xl border-t-4 border-t-[#D97706] border border-brand-rule z-10 max-h-[90vh] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-brand-rule bg-amber-50/70 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
                <div>
                  <span className="swiss-label text-[#92400E]">Duplicate Check</span>
                  <h3 className="font-display text-lg font-bold text-brand-navy">
                    Possible Same Incident Found
                  </h3>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close duplicate check modal"
                onClick={() => setShowSimilarModal(false)}
                className="p-1 text-brand-muted hover:text-brand-navy cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <p className="text-xs text-brand-navy leading-relaxed">
                Before creating a new blotter (
                <strong className="tabular-nums">{nextEntryNumber}</strong>), check if this report
                is follow-up information for an existing open or pending case below. If it is the{" "}
                <strong>same incident</strong>, open that record to add{" "}
                <strong>Supplementary Info</strong> instead of creating a new entry number.
              </p>

              <div className="space-y-2.5">
                {sameIncidentMatches.map(({ entry: match, reasons }) => (
                  <div
                    key={match.id}
                    className="p-3.5 rounded-md bg-amber-50/50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-brand-navy tabular-nums">
                          {match.entryNo}
                        </span>
                        <span className="text-brand-muted">{match.incidentDate}</span>
                        <StatusBadge status={match.status} />
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                          {reasons.join(" · ")}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-brand-navy break-words">
                        {match.complainantName} vs. {match.respondentName}
                      </p>
                      <p className="text-xs text-brand-muted">
                        {match.natureOfComplaint} · {match.locationZone}
                      </p>
                    </div>
                    {match.status === "Pending" ? (
                      <button
                        type="button"
                        onClick={() => {
                          recordMatchVerification({
                            matchedEntryId: match.id,
                            personMatch: "same_person",
                            incidentMatch: "same_incident",
                            notes: "Verified as same incident during intake; adding supplementary info.",
                          }).catch(() => {});
                          router.push(`/blotter/${match.id}?tab=supplementary`);
                        }}
                        className="shrink-0 h-9 px-3.5 rounded-md bg-brand-navy hover:bg-brand-royal text-white text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors cursor-pointer"
                      >
                        Yes, Same Incident — Add Supplementary Info
                      </button>
                    ) : (
                      <Link
                        href={`/blotter/${match.id}`}
                        className="shrink-0 h-9 px-3.5 rounded-md bg-white hover:bg-slate-50 border border-brand-rule text-brand-navy text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors"
                      >
                        View Existing ({match.status})
                      </Link>
                    )}
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-md bg-white border border-brand-rule flex flex-wrap items-center gap-4 text-xs">
                <span className="font-semibold text-brand-navy">Person match verification:</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="matchPersonChoice"
                    checked={matchPersonChoice === "same_person"}
                    onChange={() => setMatchPersonChoice("same_person")}
                  />
                  <span>Same person (different incident)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="matchPersonChoice"
                    checked={matchPersonChoice === "different_person"}
                    onChange={() => setMatchPersonChoice("different_person")}
                  />
                  <span>Different person</span>
                </label>
              </div>

              <label className="flex items-start gap-2.5 p-3.5 rounded-md bg-brand-gray border border-brand-rule cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedSeparateIncident}
                  onChange={(e) => setConfirmedSeparateIncident(e.target.checked)}
                  className="mt-0.5 accent-brand-navy"
                />
                <span className="text-xs text-brand-navy leading-relaxed">
                  I checked the open record(s) above and confirm this is a{" "}
                  <strong>separate, new incident</strong> that requires a new blotter number.
                </span>
              </label>
            </div>

            <div className="px-6 py-4 border-t border-brand-rule bg-brand-gray flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSimilarModal(false)}
                className="h-9 px-4 bg-white hover:bg-slate-50 border border-brand-rule text-xs font-bold uppercase tracking-wider text-brand-muted cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={!confirmedSeparateIncident}
                onClick={() => {
                  if (sameIncidentMatches[0]) {
                    recordMatchVerification({
                      matchedEntryId: sameIncidentMatches[0].entry.id,
                      personMatch: matchPersonChoice,
                      incidentMatch: "different_incident",
                      notes: "Verified as separate incident before creating new draft.",
                    }).catch(() => {});
                  }
                  setShowSimilarModal(false);
                  setShowReviewModal(true);
                }}
                className="h-9 px-5 bg-[#D97706] hover:bg-[#B45309] disabled:opacity-45 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                Continue as New Draft
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRE-SAVE CONFIRMATION MODAL */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => setShowReviewModal(false)}
          />
          <div className="relative bg-white w-full max-w-2xl border-t-4 border-t-brand-royal border border-brand-rule z-10 max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-brand-rule flex items-center justify-between">
              <div>
                <span className="swiss-label text-brand-royal">Draft Review</span>
                <h3 className="font-display text-lg font-bold text-brand-navy">
                  Save Blotter Draft (Reference # assigned on Complainant Confirmation)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="p-1 text-brand-muted hover:text-brand-navy"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs bg-brand-gray p-4 border border-brand-rule">
                <div>
                  <span className="swiss-label block">Date Filed / Ref</span>
                  <span className="tabular-nums font-bold text-brand-navy">
                    {dateFiled} · {logbookRef}
                  </span>
                </div>
                <div>
                  <span className="swiss-label block">Recorded by & Status</span>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-brand-navy">{recordedByLabel}</span>
                    <StatusBadge status="Draft" />
                  </div>
                </div>
                <div>
                  <span className="swiss-label block">Complainant</span>
                  <span className="font-bold text-brand-navy">{complainantName}</span>
                  <span className="block text-brand-muted">{complainantAddress}</span>
                </div>
                <div>
                  <span className="swiss-label block">Respondent</span>
                  <span className="font-bold text-brand-navy">
                    {isUnidentified ? "UNKNOWN (Unidentified)" : respondentName}
                  </span>
                  <span className="block text-brand-muted">
                    {isUnidentified
                      ? "Endorsed to PNP Mandaluyong"
                      : respondentAddress || "Address not provided"}
                  </span>
                </div>
                <div>
                  <span className="swiss-label block">Incident Date / Time</span>
                  <span className="tabular-nums text-brand-navy">
                    {incidentDate} @ {incidentTime}
                  </span>
                </div>
                <div>
                  <span className="swiss-label block">Nature & Zone</span>
                  <span className="font-semibold text-brand-navy">{finalNature}</span>
                  <span className="block text-brand-muted">
                    {withinJurisdiction ? locationZone : `Referred to ${referredTo}`}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <VerificationBadge status={verificationForSave} />
                {addressNeedsReview && (
                  <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-[#FEF6E7] text-[#92400E] border border-[#D97706]">
                    Address needs review
                  </span>
                )}
                <span className="text-brand-muted">
                  {verificationForSave === "Pending Verification"
                    ? "Saved as Pending Verification. It will not count in dashboards until verified."
                    : "Saved as Verified."}
                </span>
              </div>

              <div>
                <span className="swiss-label block mb-1">Statement of Complaint</span>
                <p className="text-xs leading-relaxed text-brand-navy p-3 border border-brand-rule bg-white whitespace-pre-wrap">
                  {statementOfComplaint}
                </p>
              </div>
            </div>

            {saveError && (
              <div className="px-6 py-2.5 bg-[#FEF2F2] border-t border-[#DC2626] text-xs text-[#991B1B]">
                {saveError}
              </div>
            )}

            <div className="px-6 py-4 border-t border-brand-rule bg-brand-gray flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowReviewModal(false)}
                className="h-9 px-4 bg-white border border-brand-rule text-xs font-bold uppercase tracking-wider text-brand-muted disabled:opacity-50"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmSave}
                className="h-9 px-5 bg-brand-navy hover:bg-brand-royal text-white text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-60"
              >
                {saving ? "Saving Draft..." : "Save as Draft for Confirmation"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
