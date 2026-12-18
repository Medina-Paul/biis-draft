"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { authClient } from "@/lib/auth/client";
import {
  isInactiveCaseStatus,
  type AddressParts,
  type AuditLogEntry,
  type BlotterEntry,
  type CaseStatus,
  type CaseUpdate,
  type ConfirmationResult,
  type CorrectionRequest,
  type CorrectionRequestType,
  type ReadinessChecklist,
  type StaffProfile,
  type SystemSettings,
  type TriageTrack,
  type UserRole,
  type VerificationStatus,
} from "@/lib/types";
import type { CorrectableField } from "@/lib/corrections";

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
  lastBackupAt: "2026-12-12T02:00:00+08:00",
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
    actorName: "Desk Officer",
    description: "Encode blotter forms, run repeat-match lookup, print extracts & referrals",
  },
  lupon: {
    label: "Lupon",
    short: "LUPON",
    actorName: "Lupon",
    description: "View and update cases referred to the Lupon",
  },
  bantay_bayan: {
    label: "Bantay Bayan (Barangay Tanod)",
    short: "BANTAY",
    actorName: "Bantay Bayan (Barangay Tanod)",
    description: "View incident frequency by area, with no personal information",
  },
  captain: {
    label: "Barangay Captain / Admin",
    short: "CAPTAIN",
    actorName: "Punong Barangay",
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
  saveAsDraft?: boolean;
  referredTo?: string;
  sourceMode: "manual" | "ocr_assisted";
  scanImageDataUrl?: string;
  scanObjectKey?: string;
  verificationStatus: VerificationStatus;
}

interface BiisContextValue {
  hydrated: boolean;
  currentUser: StaffProfile | null;
  activeRole: UserRole;
  entries: BlotterEntry[];
  verifiedEntries: BlotterEntry[];
  pendingVerificationCount: number;
  repeatRespondentCount: number | null;
  auditLogs: AuditLogEntry[];
  correctionRequests: CorrectionRequest[];
  settings: SystemSettings;
  staff: StaffProfile[];
  signOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  addEntry: (
    input: NewBlotterInput,
    opts?: { onDateError?: (message: string) => void }
  ) => Promise<BlotterEntry | null>;
  confirmDraftEntry: (
    id: string,
    payload: {
      result: ConfirmationResult;
      confirmedBy?: string;
      notes?: string;
      targetStatus?: CaseStatus;
    }
  ) => Promise<{ ok: boolean; entryNo?: string; status?: CaseStatus; error?: string }>;
  updateDraftEntry: (
    id: string,
    patch: Partial<{
      complainantName: string;
      complainantAddress: string;
      complainantContact: string;
      respondentName: string;
      respondentAddress: string;
      respondentContact: string;
      placeOfIncident: string;
      natureOfComplaint: string;
      statementOfComplaint: string;
    }>
  ) => Promise<{ ok: boolean; error?: string }>;
  submitCorrectionRequest: (
    entryId: string,
    payload: {
      requestType: CorrectionRequestType;
      field?: CorrectableField;
      proposedValue?: string;
      reason: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  reviewCorrectionRequest: (
    reqId: string,
    decision: "Approved" | "Rejected",
    reviewNotes?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  recordMatchVerification: (payload: {
    sourceEntryId?: string;
    matchedEntryId: string;
    personMatch: "same_person" | "different_person";
    incidentMatch: "same_incident" | "different_incident";
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  lockEntry: (id: string) => Promise<void>;
  addCaseUpdate: (
    id: string,
    payload: {
      updateType: CaseUpdate["updateType"];
      notes: string;
      newStatus?: CaseStatus;
      newTrack?: TriageTrack;
      referredTo?: string;
    }
  ) => Promise<void>;
  addSupplementaryInfo: (id: string, notes: string) => Promise<{ ok: boolean; error?: string }>;
  confirmAddress: (id: string) => Promise<boolean>;
  voidEntry: (id: string, reason: string) => Promise<void>;
  verifyEntry: (id: string) => Promise<void>;
  toggleSetting: (key: "heatmapEnabled" | "ocrEnabled") => Promise<void>;
  setReadiness: (key: keyof ReadinessChecklist, value: boolean) => Promise<void>;
  setThreshold: (count: number, days: number) => Promise<void>;
  runBackup: () => Promise<void>;
  correctEntry: (
    id: string,
    field: CorrectableField,
    newValue: string,
    reason: string
  ) => Promise<boolean>;
  recordAudit: (action: AuditLogEntry["action"], entityId: string, details: string) => void;
  createStaff: (input: {
    email: string;
    fullName: string;
    password: string;
    role: UserRole;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateStaff: (
    userId: string,
    patch: { role?: UserRole; fullName?: string; isActive?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>;
  resetStaffPassword: (
    userId: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  nextEntryNumber: string;
}

const BiisContext = createContext<BiisContextValue | null>(null);

export function BiisProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublicAuthRoute = pathname === "/login" || pathname === "/reset-password";

  const [currentUser, setCurrentUser] = useState<StaffProfile | null>(null);
  const [entries, setEntries] = useState<BlotterEntry[]>([]);
  const [repeatRespondentCount, setRepeatRespondentCount] = useState<number | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [correctionRequests, setCorrectionRequests] = useState<CorrectionRequest[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const loadedOnceRef = useRef(false);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        window.location.href = `/login?redirectTo=${encodeURIComponent(pathnameRef.current || "/")}`;
        return;
      }
      const data = await res.json();
      if (data.ok) {
        setCurrentUser(data.user);
        setEntries(data.entries ?? []);
        setRepeatRespondentCount(
          typeof data.repeatRespondentCount === "number" ? data.repeatRespondentCount : null
        );
        setSettings(data.settings ?? DEFAULT_SETTINGS);
        setAuditLogs(data.auditLogs ?? []);
        setCorrectionRequests(data.correctionRequests ?? []);
        setStaff(data.staff ?? []);
      }
    } catch {
      // Keep current state on transient network error
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (isPublicAuthRoute) {
      loadedOnceRef.current = false;
      setHydrated(true);
      return;
    }
    if (loadedOnceRef.current) return;
    loadedOnceRef.current = true;
    loadBootstrap();
  }, [isPublicAuthRoute, loadBootstrap]);

  const activeRole: UserRole = currentUser?.role ?? "bantay_bayan";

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

  const appendAudit = (audit?: AuditLogEntry | null) => {
    if (!audit) return;
    setAuditLogs((prev) => [audit, ...prev]);
  };

  const signOut = async () => {
    await fetch("/api/auth-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "LOGOUT" }),
    }).catch(() => {});
    await authClient.signOut();
    window.location.href = "/login";
  };

  const recordAudit = (
    action: AuditLogEntry["action"],
    entityId: string,
    details: string
  ) => {
    if (!currentUser) return;
    fetch("/api/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, entityId, details }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.ok && data.audit) appendAudit(data.audit);
      })
      .catch(() => {});
  };

  const addEntry = async (
    input: NewBlotterInput,
    opts?: { onDateError?: (message: string) => void }
  ): Promise<BlotterEntry | null> => {
    try {
      const res = await fetch("/api/blotters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const text = await res.text();
      let data: { ok?: boolean; entry?: BlotterEntry; audit?: AuditLogEntry; error?: string } = {};
      try {
        data = JSON.parse(text);
      } catch {
        opts?.onDateError?.(`Server error (${res.status}). Please retry.`);
        return null;
      }
      if (!res.ok || !data.ok || !data.entry) {
        if (typeof data?.error === "string") opts?.onDateError?.(data.error);
        return null;
      }
      setEntries((prev) => [data.entry!, ...prev]);
      appendAudit(data.audit);
      return data.entry;
    } catch {
      opts?.onDateError?.("Network error while saving draft. Please retry.");
      return null;
    }
  };

  const verifyEntry = async (id: string) => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/verify`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok || !data.ok || data.alreadyVerified) return;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              verificationStatus: "Verified",
              verifiedBy: data.verifiedBy,
              verifiedAt: data.verifiedAt,
              updates: [...e.updates, data.update],
            }
          : e
      )
    );
    appendAudit(data.audit);
  };

  const lockEntry = async (id: string) => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/lock`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              isLocked: true,
              lockedAt: data.lockedAt,
              updates: [...e.updates, data.update],
            }
          : e
      )
    );
    appendAudit(data.audit);
  };

  const addCaseUpdate = async (
    id: string,
    payload: {
      updateType: CaseUpdate["updateType"];
      notes: string;
      newStatus?: CaseStatus;
      newTrack?: TriageTrack;
      referredTo?: string;
    }
  ) => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/updates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              status: payload.newStatus ?? e.status,
              triageTrack: payload.newTrack ?? e.triageTrack,
              referredTo:
                payload.referredTo !== undefined ? payload.referredTo : e.referredTo,
              statusHistory: [...(e.statusHistory ?? []), ...(data.statusHistory ?? [])],
              updates: [...e.updates, data.update],
            }
          : e
      )
    );
    appendAudit(data.audit);
  };

  const addSupplementaryInfo = async (
    id: string,
    notes: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/supplementary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Could not add supplementary info." };
    }
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              supplementaryInfo: [...(e.supplementaryInfo ?? []), data.supplementaryInfo],
            }
          : e
      )
    );
    appendAudit(data.audit);
    return { ok: true };
  };

  const confirmDraftEntry: BiisContextValue["confirmDraftEntry"] = async (id, payload) => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Could not process confirmation." };
    }
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              entryNo: data.entryNo ?? e.entryNo,
              status: data.status ?? e.status,
              confirmations: [...(e.confirmations ?? []), data.confirmation],
              statusHistory: [...(e.statusHistory ?? []), ...(data.statusHistory ?? [])],
            }
          : e
      )
    );
    appendAudit(data.audit);
    return { ok: true, entryNo: data.entryNo, status: data.status };
  };

  const updateDraftEntry: BiisContextValue["updateDraftEntry"] = async (id, patch) => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/draft`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Could not update draft." };
    }
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...data.updated } : e)));
    return { ok: true };
  };

  const submitCorrectionRequest: BiisContextValue["submitCorrectionRequest"] = async (
    entryId,
    payload
  ) => {
    const res = await fetch(
      `/api/blotters/${encodeURIComponent(entryId)}/correction-requests`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Could not submit request." };
    }
    setCorrectionRequests((prev) => [data.request, ...prev]);
    setEntries((prev) =>
      prev.map((e) =>
        e.id === entryId
          ? { ...e, correctionRequests: [data.request, ...(e.correctionRequests ?? [])] }
          : e
      )
    );
    appendAudit(data.audit);
    return { ok: true };
  };

  const reviewCorrectionRequest: BiisContextValue["reviewCorrectionRequest"] = async (
    reqId,
    decision,
    reviewNotes
  ) => {
    const res = await fetch(
      `/api/correction-requests/${encodeURIComponent(reqId)}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reviewNotes }),
      }
    );
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Could not review request." };
    }
    await loadBootstrap();
    return { ok: true };
  };

  const recordMatchVerification: BiisContextValue["recordMatchVerification"] = async (
    payload
  ) => {
    try {
      const res = await fetch("/api/record-matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || "Could not save match verification." };
      }
      appendAudit(data.audit);
      return { ok: true };
    } catch {
      return { ok: false, error: "Could not reach match verification endpoint." };
    }
  };

  const confirmAddress = async (id: string): Promise<boolean> => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/confirm-address`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return false;
    setEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, addressNeedsReview: false } : e))
    );
    appendAudit(data.audit);
    return true;
  };

  const voidEntry = async (id: string, reason: string) => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/void`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return;
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              status: "Voided",
              isLocked: true,
              lockedAt: data.lockedAt,
              updates: [...e.updates, data.update],
            }
          : e
      )
    );
    appendAudit(data.audit);
  };

  const correctEntry = async (
    id: string,
    field: CorrectableField,
    newValue: string,
    reason: string
  ): Promise<boolean> => {
    const res = await fetch(`/api/blotters/${encodeURIComponent(id)}/corrections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ field, newValue, reason }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return false;
    setEntries((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        const next: BlotterEntry = {
          ...e,
          [field]: newValue.trim(),
          lat: field === "locationZone" ? data.lat : e.lat,
          lng: field === "locationZone" ? data.lng : e.lng,
          corrections: [...(e.corrections ?? []), data.correction],
          updates: [...e.updates, data.update],
        };
        if (field === "placeOfIncident") {
          next.placeOfIncidentParts = undefined;
        }
        return next;
      })
    );
    appendAudit(data.audit);
    return true;
  };

  const patchSettings = async (payload: Record<string, unknown>) => {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return;
    setSettings(data.settings);
    appendAudit(data.audit);
  };

  const toggleSetting = (key: "heatmapEnabled" | "ocrEnabled") =>
    patchSettings({ toggleKey: key });

  const setReadiness = (key: keyof ReadinessChecklist, value: boolean) =>
    patchSettings({ readinessKey: key, readinessValue: value });

  const setThreshold = (count: number, days: number) =>
    patchSettings({ thresholdCount: count, thresholdDays: days });

  const runBackup = () => patchSettings({ runBackup: true });

  const createStaff = async (input: {
    email: string;
    fullName: string;
    password: string;
    role: UserRole;
  }): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch("/api/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Failed to create staff account." };
    }
    setStaff((prev) => {
      const exists = prev.some((s) => s.userId === data.staff.userId);
      return exists
        ? prev.map((s) => (s.userId === data.staff.userId ? data.staff : s))
        : [...prev, data.staff];
    });
    appendAudit(data.audit);
    return { ok: true };
  };

  const updateStaff = async (
    userId: string,
    patch: { role?: UserRole; fullName?: string; isActive?: boolean }
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch(`/api/staff/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Failed to update staff account." };
    }
    setStaff((prev) => prev.map((s) => (s.userId === userId ? data.staff : s)));
    appendAudit(data.audit);
    return { ok: true };
  };

  const resetStaffPassword = async (
    userId: string,
    newPassword: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch(`/api/staff/${encodeURIComponent(userId)}/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Failed to reset password." };
    }
    appendAudit(data.audit);
    return { ok: true };
  };

  const verifiedEntries = useMemo(
    () => entries.filter((e) => e.verificationStatus === "Verified"),
    [entries]
  );
  const pendingVerificationCount = useMemo(
    () =>
      entries.filter(
        (e) =>
          e.verificationStatus === "Pending Verification" && !isInactiveCaseStatus(e.status)
      ).length,
    [entries]
  );

  return (
    <BiisContext.Provider
      value={{
        hydrated,
        currentUser,
        activeRole,
        entries,
        verifiedEntries,
        pendingVerificationCount,
        repeatRespondentCount,
        auditLogs,
        correctionRequests,
        settings,
        staff,
        signOut,
        refreshWorkspace: loadBootstrap,
        addEntry,
        confirmDraftEntry,
        updateDraftEntry,
        submitCorrectionRequest,
        reviewCorrectionRequest,
        recordMatchVerification,
        lockEntry,
        addCaseUpdate,
        addSupplementaryInfo,
        confirmAddress,
        voidEntry,
        verifyEntry,
        toggleSetting,
        setReadiness,
        setThreshold,
        runBackup,
        correctEntry,
        recordAudit,
        createStaff,
        updateStaff,
        resetStaffPassword,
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
