"use client";

import { useCallback, useEffect, useState } from "react";
import { useBiis } from "./BiisProvider";

export const REFRESH_INTERVAL_MS = 60_000;

/**
 * Live dashboard snapshot backed by Neon Postgres via `refreshWorkspace`.
 * Auto-refreshes every 60 seconds and on demand.
 */
export function useDashboardSnapshot() {
  const { verifiedEntries, pendingVerificationCount, refreshWorkspace } = useBiis();
  const [refreshedAt, setRefreshedAt] = useState<Date>(() => new Date());

  const refresh = useCallback(async () => {
    await refreshWorkspace();
    setRefreshedAt(new Date());
  }, [refreshWorkspace]);

  useEffect(() => {
    const id = setInterval(() => {
      void refresh();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  return {
    entries: verifiedEntries,
    pending: pendingVerificationCount,
    refreshedAt,
    refresh,
  };
}

export function formatClock(date: Date): string {
  return date.toLocaleTimeString("en-GB", { hour12: false });
}
