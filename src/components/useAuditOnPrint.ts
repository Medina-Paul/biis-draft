"use client";

import { useEffect, useRef } from "react";
import { useBiis } from "./BiisProvider";

/**
 * Writes a PRINT_EXTRACT audit entry whenever the browser starts printing,
 * whether from the page's Print button or from Ctrl+P.
 */
export function useAuditOnPrint(entityId: string, details: string, enabled = true) {
  const { recordAudit } = useBiis();
  const latest = useRef({ recordAudit, entityId, details, enabled });
  latest.current = { recordAudit, entityId, details, enabled };

  useEffect(() => {
    const onBeforePrint = () => {
      const { recordAudit: audit, entityId: id, details: text, enabled: on } = latest.current;
      if (on) audit("PRINT_EXTRACT", id, text);
    };
    window.addEventListener("beforeprint", onBeforePrint);
    return () => window.removeEventListener("beforeprint", onBeforePrint);
  }, []);
}
