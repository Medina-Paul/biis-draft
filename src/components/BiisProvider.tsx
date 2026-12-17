"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { authClient } from "@/lib/auth/client";
import type {
  AddressParts,
  AuditLogEntry,
  BlotterEntry,
  CaseStatus,
  CaseUpdate,
  ReadinessChecklist,
  StaffProfile,
  SystemSettings,
  TriageTrack,
  UserRole,
  VerificationStatus,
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
    label: "Lupon Secretary",
    short: "LUPON",
    actorName: "Lupon Secretary",
    description: "Manage mediation hearings, settlements, and Certificate to File Action (CFA)",
  },
  bantay_bayan: {
    label: "Bantay Bayan Chief",
    short: "BANTAY",
    actorName: "Bantay Bayan Chief",
    description: "Review active dispatches and view area-level Barangay Malamig hotspot counts",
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
  settings: SystemSettings;
  staff: StaffProfile[];
  signOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  addEntry: (
    input: NewBlotterInput,
    opts?: { onDateError?: (message: string) => void }
  ) => Promise<BlotterEntry | null>;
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
    const res = await fetch("/api/blotters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      // The server rejected the dates (for example, the device clock is ahead of Philippine time).
      if (data?.fieldErrors && typeof data.error === "string") opts?.onDateError?.(data.error);
      return null;
    }
    setEntries((prev) => [data.entry, ...prev]);
    appendAudit(data.audit);
    return data.entry as BlotterEntry;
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
      prev.map((e) => (e.id === id ? { ...e, updates: [...e.updates, data.update] } : e))
    );
    appendAudit(data.audit);
    return { ok: true };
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
        (e) => e.verificationStatus === "Pending Verification" && e.status !== "Voided"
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
        settings,
        staff,
        signOut,
        refreshWorkspace: loadBootstrap,
        addEntry,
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
