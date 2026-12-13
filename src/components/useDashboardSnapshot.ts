"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useBiis } from "./BiisProvider";

export const REFRESH_INTERVAL_MS = 60_000;

/**
 * Dashboard data snapshot. Recomputed from the store every 60 seconds, or on demand.
 * A newly verified record appears at the next refresh without a page reload.
 */
export function useDashboardSnapshot() {
  const { verifiedEntries, pendingVerificationCount } = useBiis();

  const latest = useRef({ verifiedEntries, pendingVerificationCount });
  latest.current = { verifiedEntries, pendingVerificationCount };

  const [snapshot, setSnapshot] = useState(() => ({
    entries: verifiedEntries,
    pending: pendingVerificationCount,
    refreshedAt: new Date(),
  }));

  const refresh = useCallback(() => {
    setSnapshot({
      entries: latest.current.verifiedEntries,
      pending: latest.current.pendingVerificationCount,
      refreshedAt: new Date(),
    });
  }, []);

  useEffect(() => {
    const id = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  return { ...snapshot, refresh };
}

export function formatClock(date: Date): string {
  return date.toLocaleTimeString("en-GB", { hour12: false });
}
