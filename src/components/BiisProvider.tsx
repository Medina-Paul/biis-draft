"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type {
  AuditLogEntry,
  BlotterEntry,
  CaseStatus,
  CaseUpdate,
  SystemSettings,
  TriageTrack,
  UserRole,
} from "@/lib/types";
import { getZoneCoords } from "@/lib/malamig-zones";

const STORAGE_KEY = "biis_malamig_state_v1";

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
}

interface BiisContextValue {
  entries: BlotterEntry[];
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
  toggleSetting: (key: keyof SystemSettings) => void;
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
  const [settings, setSettings] = useState<SystemSettings>({
    heatmapEnabled: true,
    ocrEnabled: true,
  });
  const [activeRole, setActiveRole] = useState<UserRole>("captain");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.entries) && parsed.entries.length > 0) {
          setEntries(parsed.entries);
        }
        if (Array.isArray(parsed.auditLogs)) {
          setAuditLogs(parsed.auditLogs);
        }
        if (parsed.settings) {
          setSettings(parsed.settings);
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
            input.sourceMode === "ocr_assisted" ? "OCR-assisted verification" : "1:1 manual intake"
          } (${input.logbookRef || "Physical Form"}) and triaged to ${input.triageTrack}.`,
        },
      ],
    };

    setEntries((prev) => [created, ...prev]);
    recordAudit(
      input.sourceMode === "ocr_assisted" ? "OCR_EXTRACT" : "CREATE_ENTRY",
      entryNo,
      `Created blotter ${entryNo} (${created.natureOfComplaint}) — Triaged to ${created.triageTrack}.`
    );
    return created;
  };

  const lockEntry = (id: string) => {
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
    const nowIso = new Date().toISOString();
    const actor = ROLE_META[activeRole].actorName;
    let targetNo = id;

    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.id !== id) return entry;
        targetNo = entry.entryNo;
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

  const toggleSetting = (key: keyof SystemSettings) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      recordAudit(
        "TOGGLE_SETTING",
        "system_settings",
        `Set ${key} to ${next[key] ? "ENABLED" : "DISABLED"}.`
      );
      return next;
    });
  };

  const resetDemoData = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    setEntries(initialEntries);
    setAuditLogs(buildInitialAuditLogs(initialEntries));
    setSettings({ heatmapEnabled: true, ocrEnabled: true });
  };

  return (
    <BiisContext.Provider
      value={{
        entries,
        auditLogs,
        settings,
        activeRole,
        setActiveRole,
        addEntry,
        lockEntry,
        addCaseUpdate,
        voidEntry,
        toggleSetting,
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
