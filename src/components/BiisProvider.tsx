"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { addressesNeedReview } from "@/lib/address";
import type {
  AddressParts,
  AuditLogEntry,
  BlotterEntry,
  CaseStatus,
  CaseUpdate,
  CorrectionRecord,
  ReadinessChecklist,
  StatusHistoryItem,
  SystemSettings,
  TriageTrack,
  UserRole,
  VerificationStatus,
} from "@/lib/types";
import { COMPLAINT_CATEGORIES, getZoneCoords, MALAMIG_ZONES } from "@/lib/malamig-zones";
import { allowedStatusChanges, can } from "@/lib/permissions";
import { CORRECTABLE_FIELDS, type CorrectableField } from "@/lib/corrections";

const STORAGE_KEY = "biis_malamig_state_v1";

const DEFAULT_READINESS: ReadinessChecklist = {
  pbApproval: false,
  privacyImpactAssessment: false,
  dpoDesignated: false,
};

const DEFAULT_SETTINGS: SystemSettings = {
  heatmapEnabled: true,
  ocrEnabled: true,
  readiness: DEFAULT_READINESS,
  threshold: { count: 3, days: 30 },
  lastBackupAt: "2026-12-12T02:00:00+08:00", // mock value
};

export const READINESS_LABELS: Record<keyof ReadinessChecklist, string> = {
  pbApproval: "Punong Barangay approval",
  privacyImpactAssessment: "Privacy Impact Assessment completed",
  dpoDesignated: "Data Protection Officer designated",
};

export const ROLE_META: Record<
  UserRole,
  { label: string; short: string; actorName: string; description: string }
> = {
  desk_officer: {
    label: "Desk Officer / Encoder",
    short: "DESK",
    actorName: "Desk Officer M. Reyes",
    description: "Encode blotter forms, run repeat-match lookup, print extracts & referrals",
  },
  lupon: {
    label: "Lupon Secretary",
    short: "LUPON",
    actorName: "Lupon Sec. R. Soriano",
    description: "Manage mediation hearings, settlements, and Certificate to File Action (CFA)",
  },
  bantay_bayan: {
    label: "Bantay Bayan Chief",
    short: "BANTAY",
    actorName: "Bantay Chief D. Mendoza",
    description: "Review active dispatches and view area-level Barangay Malamig hotspot counts",
  },
  captain: {
    label: "Barangay Captain / Admin",
    short: "CAPTAIN",
    actorName: "PB Cynthia M. Caluya",
    description: "Full oversight, monthly analytics, void approvals, feature toggles & audit trail",
  },
};

export interface NewBlotterInput {
  complainantAddressParts?: AddressParts;
  respondentAddressParts?: AddressParts;
  placeOfIncidentParts?: AddressParts;
  logbookRef: string;
  dateFiled: string;
  complainantName: string;
  age: number | null;
  sex: string;
  civilStatus: string;
  complainantAddress: string;
  complainantContact: string;
  respondentName: string;
  isUnidentified: boolean;
  respondentAddress: string;
  respondentContact: string;
  respondentIsResident: boolean;
  incidentDate: string;
  incidentTime: string;
  placeOfIncident: string;
  locationZone: string;
  natureOfComplaint: string;
  statementOfComplaint: string;
  withinJurisdiction: boolean;
  triageTrack: TriageTrack;
  status: CaseStatus;
  referredTo?: string;
  sourceMode: "manual" | "ocr_assisted";
  scanImageDataUrl?: string;
  verificationStatus: VerificationStatus;
}

interface BiisContextValue {
  hydrated: boolean;
  entries: BlotterEntry[];
  /** Only Verified records feed dashboards and the hotspot map. */
  verifiedEntries: BlotterEntry[];
  pendingVerificationCount: number;
  auditLogs: AuditLogEntry[];
  settings: SystemSettings;
  activeRole: UserRole;
  setActiveRole: (role: UserRole) => void;
  addEntry: (input: NewBlotterInput) => BlotterEntry;
  lockEntry: (id: string) => void;
  addCaseUpdate: (
    id: string,
    payload: {
      updateType: CaseUpdate["updateType"];
      notes: string;
      newStatus?: CaseStatus;
      newTrack?: TriageTrack;
      referredTo?: string;
    }
  ) => void;
  voidEntry: (id: string, reason: string) => void;
  verifyEntry: (id: string) => void;
  toggleSetting: (key: "heatmapEnabled" | "ocrEnabled") => void;
  setReadiness: (key: keyof ReadinessChecklist, value: boolean) => void;
  setThreshold: (count: number, days: number) => void;
  runBackup: () => void;
  correctEntry: (
    id: string,
    field: CorrectableField,
    newValue: string,
    reason: string
  ) => boolean;
  recordAudit: (action: AuditLogEntry["action"], entityId: string, details: string) => void;
  resetDemoData: () => void;
  nextEntryNumber: string;
}

const BiisContext = createContext<BiisContextValue | null>(null);

function buildInitialAuditLogs(entries: BlotterEntry[]): AuditLogEntry[] {
  const sample = entries.slice(0, 6);
  return [
    {
      id: "aud-init-1",
      timestamp: "2026-12-06T08:00:00+08:00",
      actor: "PB Cynthia M. Caluya",
      role: "captain",
      action: "TOGGLE_SETTING",
      entityId: "system_settings",
      details: "Enabled Barangay Malamig Hotspot Map and Optional Assisted OCR preview modules.",
    },
    ...sample.map((entry, idx) => ({
      id: `aud-seed-${idx + 2}`,
      timestamp: `${entry.dateFiled}T10:${String(10 + idx * 7).padStart(2, "0")}:00+08:00`,
      actor: entry.encodedBy,
      role: "desk_officer" as UserRole,
      action: (idx === 1 ? "PRINT_EXTRACT" : "CREATE_ENTRY") as AuditLogEntry["action"],
      entityId: entry.entryNo,
      details:
        idx === 1
          ? `Printed official blotter extract (${entry.logbookRef}) for ${entry.triageTrack}.`
          : `Encoded blotter ${entry.entryNo} (${entry.logbookRef}) — ${entry.natureOfComplaint}.`,
    })),
  ];
}

export function BiisProvider({
  initialEntries,
  children,
}: {
  initialEntries: BlotterEntry[];
  children: React.ReactNode;
}) {
  const [entries, setEntries] = useState<BlotterEntry[]>(initialEntries);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    buildInitialAuditLogs(initialEntries)
  );
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [activeRole, setActiveRole] = useState<UserRole>("captain");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.entries) && parsed.entries.length > 0) {
          // Records saved before verification states existed count as Verified.
          setEntries(
            (parsed.entries as BlotterEntry[]).map((e) => ({
              ...e,
              verificationStatus: e.verificationStatus ?? "Verified",
            }))
          );
        }
        if (Array.isArray(parsed.auditLogs)) {
          setAuditLogs(parsed.auditLogs);
        }
        if (parsed.settings) {
          setSettings({
            ...DEFAULT_SETTINGS,
            ...parsed.settings,
            readiness: { ...DEFAULT_READINESS, ...(parsed.settings.readiness ?? {}) },
            threshold: { ...DEFAULT_SETTINGS.threshold, ...(parsed.settings.threshold ?? {}) },
          });
        }
        if (parsed.activeRole) {
          setActiveRole(parsed.activeRole);
        }
      }
    } catch {
      // Ignore malformed storage and keep seed data
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ entries, auditLogs, settings, activeRole })
      );
    } catch {
      // Ignore storage quota issues (e.g. large scan previews)
    }
  }, [entries, auditLogs, settings, activeRole, hydrated]);

  const nextEntryNumber = useMemo(() => {
    let maxNum = 0;
    for (const entry of entries) {
      const m = entry.entryNo.match(/(\d+)$/);
      if (m) {
        maxNum = Math.max(maxNum, Number.parseInt(m[1], 10));
      }
    }
    return `BLM-2026-${String(maxNum + 1).padStart(4, "0")}`;
  }, [entries]);

  const recordAudit = (
    action: AuditLogEntry["action"],
    entityId: string,
    details: string
  ) => {
    const actor = ROLE_META[activeRole].actorName;
    const item: AuditLogEntry = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      actor,
      role: activeRole,
      action,
      entityId,
      details,
    };
    setAuditLogs((prev) => [item, ...prev]);
  };

  const addEntry = (input: NewBlotterInput): BlotterEntry => {
    const entryNo = nextEntryNumber;
    const coords = getZoneCoords(input.locationZone, entryNo);
    const actor = ROLE_META[activeRole].actorName;
    const nowIso = new Date().toISOString();

    const created: BlotterEntry = {
      id: entryNo.toLowerCase(),
      entryNo,
      logbookRef: input.logbookRef.trim() || `Book 2, p. ${entries.length - 29}`,
      dateFiled: input.dateFiled,
      complainantName: input.complainantName.trim(),
      age: input.age,
      sex: input.sex,
      civilStatus: input.civilStatus,
      complainantAddress: input.complainantAddress.trim(),
      complainantContact: input.complainantContact.trim(),
      respondentName: input.isUnidentified ? "UNKNOWN" : input.respondentName.trim(),
      isUnidentified: input.isUnidentified,
      respondentAddress: input.isUnidentified ? "" : input.respondentAddress.trim(),
      respondentContact: input.isUnidentified ? "" : input.respondentContact.trim(),
      respondentIsResident: input.isUnidentified ? false : input.respondentIsResident,
      incidentDate: input.incidentDate,
      incidentTime: input.incidentTime,
      placeOfIncident: input.placeOfIncident.trim(),
      locationZone: input.withinJurisdiction
        ? input.locationZone
        : "Outside Barangay Malamig",
      lat: input.withinJurisdiction ? coords.lat : null,
      lng: input.withinJurisdiction ? coords.lng : null,
      natureOfComplaint: input.natureOfComplaint,
      statementOfComplaint: input.statementOfComplaint.trim(),
      withinJurisdiction: input.withinJurisdiction,
      triageTrack: input.triageTrack,
      status: input.status,
      referredTo: input.referredTo?.trim() || undefined,
      sourceMode: input.sourceMode,
      scanImageDataUrl: input.scanImageDataUrl,
      complainantAddressParts: input.complainantAddressParts,
      respondentAddressParts: input.isUnidentified ? undefined : input.respondentAddressParts,
      placeOfIncidentParts: input.placeOfIncidentParts,
      addressNeedsReview:
        addressesNeedReview(
          input.complainantAddressParts,
          input.isUnidentified ? undefined : input.respondentAddressParts,
          input.placeOfIncidentParts
        ) || undefined,
      verificationStatus: input.verificationStatus,
      verifiedBy: input.verificationStatus === "Verified" ? actor : undefined,
      verifiedAt: input.verificationStatus === "Verified" ? nowIso : undefined,
      isLocked: false,
      encodedBy: actor,
      updates: [
        {
          id: `${entryNo}-u1`,
          timestamp: nowIso,
          author: actor,
          authorRole: activeRole,
          updateType: "status_change",
          notes: `Encoded via ${
            input.sourceMode === "ocr_assisted"
              ? input.verificationStatus === "Verified"
                ? "OCR-assisted extraction (verified against the paper form)"
                : "OCR-assisted extraction (PENDING VERIFICATION)"
              : "direct 1:1 manual intake"
          } (${input.logbookRef || "Physical Form"}) and triaged to ${input.triageTrack}.`,
        },
      ],
    };

    setEntries((prev) => [created, ...prev]);
    recordAudit(
      input.sourceMode === "ocr_assisted" ? "OCR_EXTRACT" : "CREATE_ENTRY",
      entryNo,
      `Created blotter ${entryNo} (${created.natureOfComplaint}) — Triaged to ${created.triageTrack}. Record state: ${created.verificationStatus}.`
    );
    return created;
  };

  const verifyEntry = (id: string) => {
    if (!can(activeRole, "verify")) return;
    const target = entries.find((e) => e.id === id);
    if (!target || target.verificationStatus === "Verified") return;
    const nowIso = new Date().toISOString();
    const actor = ROLE_META[activeRole].actorName;

    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.id !== id || entry.verificationStatus === "Verified") return entry;
        return {
          ...entry,
          verificationStatus: "Verified",
          verifiedBy: actor,
          verifiedAt: nowIso,
          updates: [
            ...entry.updates,
            {
              id: `${entry.entryNo}-verify-${Date.now()}`,
              timestamp: nowIso,
              author: actor,
              authorRole: activeRole,
              updateType: "status_change",
              notes:
                "Extracted fields checked against the physical form. Record marked Verified and now counts in dashboards.",
            },
          ],
        };
      })
    );
    recordAudit("VERIFY_ENTRY", target.entryNo, "Confirmed OCR-extracted fields against the physical form. State: Verified.");
  };

  const lockEntry = (id: string) => {
    if (!can(activeRole, "lock")) return;
    const nowIso = new Date().toISOString();
    const actor = ROLE_META[activeRole].actorName;
    let lockedNo = id;

    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.id !== id) return entry;
        lockedNo = entry.entryNo;
        return {
          ...entry,
          isLocked: true,
          lockedAt: nowIso,
          updates: [
            ...entry.updates,
            {
              id: `${entry.entryNo}-lock-${Date.now()}`,
              timestamp: nowIso,
              author: actor,
              authorRole: activeRole,
              updateType: "status_change",
              notes: "Original blotter narrative finalized and locked (append-only record integrity active).",
            },
          ],
        };
      })
    );
    recordAudit("LOCK_ENTRY", lockedNo, "Finalized and locked original blotter narrative.");
  };

  const addCaseUpdate = (
    id: string,
    payload: {
      updateType: CaseUpdate["updateType"];
      notes: string;
      newStatus?: CaseStatus;
      newTrack?: TriageTrack;
      referredTo?: string;
    }
  ) => {
    // Simulated server-side check: only roles allowed to update cases, and only their statuses.
    if (!can(activeRole, "update_status")) return;
    if (payload.newStatus && !allowedStatusChanges(activeRole).includes(payload.newStatus)) return;
    if (payload.newTrack && activeRole !== "captain") return;
    const target = entries.find((e) => e.id === id);
    if (!target) return;
    const targetNo = target.entryNo;
    const nowIso = new Date().toISOString();
    const actor = ROLE_META[activeRole].actorName;
    const reason = payload.notes.trim();

    // Append-only history of status, track and referral changes (who, when, to whom, why).
    const makeHistory = (
      kind: StatusHistoryItem["kind"],
      from: string,
      to: string,
      referredTo?: string
    ): StatusHistoryItem => ({
      id: `${targetNo}-h-${kind}-${Date.now()}`,
      timestamp: nowIso,
      actor,
      role: activeRole,
      kind,
      from,
      to,
      referredTo,
      reason,
    });
    const newHistory: StatusHistoryItem[] = [];
    if (payload.newStatus && payload.newStatus !== target.status) {
      newHistory.push(makeHistory("status", target.status, payload.newStatus, payload.referredTo));
    }
    if (payload.newTrack && payload.newTrack !== target.triageTrack) {
      newHistory.push(makeHistory("track", target.triageTrack, payload.newTrack));
    }
    if (payload.referredTo !== undefined && payload.referredTo !== (target.referredTo ?? "")) {
      newHistory.push(
        makeHistory("referral", target.referredTo ?? "None", payload.referredTo, payload.referredTo)
      );
    }

    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.id !== id) return entry;
        const update: CaseUpdate = {
          id: `${entry.entryNo}-u-${Date.now()}`,
          timestamp: nowIso,
          author: actor,
          authorRole: activeRole,
          updateType: payload.updateType,
          notes: payload.notes.trim(),
        };
        return {
          ...entry,
          status: payload.newStatus ?? entry.status,
          triageTrack: payload.newTrack ?? entry.triageTrack,
          referredTo: payload.referredTo !== undefined ? payload.referredTo : entry.referredTo,
          statusHistory: [...(entry.statusHistory ?? []), ...newHistory],
          updates: [...entry.updates, update],
        };
      })
    );
    recordAudit(
      "ADD_UPDATE",
      targetNo,
      `Added ${payload.updateType.replace("_", " ")} update${
        payload.newStatus ? ` (Status → ${payload.newStatus})` : ""
      }.`
    );
  };

  const voidEntry = (id: string, reason: string) => {
    if (!can(activeRole, "void")) return;
    const nowIso = new Date().toISOString();
    const actor = ROLE_META[activeRole].actorName;
    let targetNo = id;

    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.id !== id) return entry;
        targetNo = entry.entryNo;
        return {
          ...entry,
          status: "Voided",
          isLocked: true,
          lockedAt: entry.lockedAt ?? nowIso,
          updates: [
            ...entry.updates,
            {
              id: `${entry.entryNo}-void-${Date.now()}`,
              timestamp: nowIso,
              author: actor,
              authorRole: activeRole,
              updateType: "admin_void",
              notes: `ADMIN VOID APPROVED — Reason: ${reason.trim()}`,
            },
          ],
        };
      })
    );
    recordAudit("ADMIN_VOID", targetNo, `Admin voided entry with reason: ${reason.trim()}`);
  };

  const toggleSetting = (key: "heatmapEnabled" | "ocrEnabled") => {
    if (!can(activeRole, "admin")) return;
    const nextValue = !settings[key];
    setSettings((prev) => ({ ...prev, [key]: nextValue }));
    recordAudit(
      "SETTINGS_CHANGE",
      "system_settings",
      `Set ${key} to ${nextValue ? "ENABLED" : "DISABLED"}.`
    );
  };

  const setReadiness = (key: keyof ReadinessChecklist, value: boolean) => {
    if (!can(activeRole, "admin")) return;
    setSettings((prev) => ({
      ...prev,
      readiness: { ...prev.readiness, [key]: value },
    }));
    recordAudit(
      "UPDATE_READINESS",
      "deployment_readiness",
      `${READINESS_LABELS[key]}: ${value ? "CONFIRMED" : "NOT CONFIRMED"}.`
    );
  };

  const setThreshold = (count: number, days: number) => {
    if (!can(activeRole, "admin")) return;
    const safeCount = Math.min(50, Math.max(1, Math.round(count)));
    const safeDays = Math.min(365, Math.max(1, Math.round(days)));
    const previous = settings.threshold;
    if (previous.count === safeCount && previous.days === safeDays) return;
    setSettings((prev) => ({ ...prev, threshold: { count: safeCount, days: safeDays } }));
    recordAudit(
      "THRESHOLD_CHANGE",
      "threshold_rule",
      `Threshold rule changed from ${previous.count} incidents / ${previous.days} days to ${safeCount} incidents / ${safeDays} days.`
    );
  };

  const runBackup = () => {
    if (!can(activeRole, "admin")) return;
    const nowIso = new Date().toISOString();
    setSettings((prev) => ({ ...prev, lastBackupAt: nowIso }));
    recordAudit(
      "BACKUP_RUN",
      "backup",
      `Simulated backup run (${entries.length} records, ${auditLogs.length} audit events). No data left the browser.`
    );
  };

  /** Captain-only correction of a locked entry. The previous value is kept in the history. */
  const correctEntry = (
    id: string,
    field: CorrectableField,
    newValue: string,
    reason: string
  ): boolean => {
    if (!can(activeRole, "correct")) return false;
    const target = entries.find((e) => e.id === id);
    const trimmedReason = reason.trim();
    const trimmedValue = newValue.trim();
    if (!target || !target.isLocked || !trimmedReason || !trimmedValue) return false;

    const previousValue = String(target[field] ?? "");
    if (previousValue === trimmedValue) return false;
    // Controlled lists stay controlled when correcting.
    if (
      field === "natureOfComplaint" &&
      !(COMPLAINT_CATEGORIES as readonly string[]).includes(trimmedValue)
    )
      return false;
    if (
      field === "locationZone" &&
      !MALAMIG_ZONES.some(
        (z) => z.name === trimmedValue && (z.type === "outside") === !target.withinJurisdiction
      )
    )
      return false;

    const nowIso = new Date().toISOString();
    const actor = ROLE_META[activeRole].actorName;
    const label = CORRECTABLE_FIELDS[field];
    const correction: CorrectionRecord = {
      id: `${target.entryNo}-corr-${Date.now()}`,
      timestamp: nowIso,
      actor,
      role: activeRole,
      field,
      fieldLabel: label,
      previousValue,
      newValue: trimmedValue,
      reason: trimmedReason,
    };

    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.id !== id) return entry;
        const next: BlotterEntry = {
          ...entry,
          [field]: trimmedValue,
          corrections: [...(entry.corrections ?? []), correction],
          updates: [
            ...entry.updates,
            {
              id: `${entry.entryNo}-corr-note-${Date.now()}`,
              timestamp: nowIso,
              author: actor,
              authorRole: activeRole,
              updateType: "addendum",
              notes: `CORRECTION (${label}): previous value kept in history. Reason: ${trimmedReason}`,
            },
          ],
        };
        if (field === "placeOfIncident") {
          // The corrected text replaces the structured parts; the old value stays in the history.
          next.placeOfIncidentParts = undefined;
          next.addressNeedsReview =
            addressesNeedReview(entry.complainantAddressParts, entry.respondentAddressParts) ||
            undefined;
        }
        if (field === "locationZone") {
          const coords = getZoneCoords(trimmedValue, entry.entryNo);
          next.lat = entry.withinJurisdiction ? coords.lat : null;
          next.lng = entry.withinJurisdiction ? coords.lng : null;
        }
        return next;
      })
    );
    recordAudit(
      "CORRECTION",
      target.entryNo,
      `Corrected ${label}. Previous value kept in history. Reason: ${trimmedReason}`
    );
    return true;
  };

  /** Demo reset: restores seed records and settings. The audit trail is kept and gains an entry. */
  const resetDemoData = () => {
    if (!can(activeRole, "admin")) return;
    setEntries(initialEntries);
    setSettings(DEFAULT_SETTINGS);
    recordAudit(
      "SETTINGS_CHANGE",
      "demo_data",
      `Demo data reset to the seeded records (${initialEntries.length}). Audit trail preserved.`
    );
  };

  const verifiedEntries = useMemo(
    () => entries.filter((e) => e.verificationStatus === "Verified"),
    [entries]
  );
  const pendingVerificationCount = useMemo(
    () =>
      entries.filter(
        (e) => e.verificationStatus === "Pending Verification" && e.status !== "Voided"
      ).length,
    [entries]
  );

  return (
    <BiisContext.Provider
      value={{
        hydrated,
        entries,
        verifiedEntries,
        pendingVerificationCount,
        auditLogs,
        settings,
        activeRole,
        setActiveRole,
        addEntry,
        lockEntry,
        addCaseUpdate,
        voidEntry,
        verifyEntry,
        toggleSetting,
        setReadiness,
        setThreshold,
        runBackup,
        correctEntry,
        recordAudit,
        resetDemoData,
        nextEntryNumber,
      }}
    >
      {children}
    </BiisContext.Provider>
  );
}

export function useBiis() {
  const ctx = useContext(BiisContext);
  if (!ctx) {
    throw new Error("useBiis must be used inside BiisProvider");
  }
  return ctx;
}
