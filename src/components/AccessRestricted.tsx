"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { ROLE_META, useBiis } from "./BiisProvider";
import { defaultHomeRoute } from "@/lib/permissions";

/**
 * Shown when the active role may not open a page or record.
 * Writes one ACCESS_DENIED audit entry per attempt (simulated server-side control).
 */
export function AccessRestricted({
  attempted,
  note,
}: {
  attempted: string;
  note?: string;
}) {
  const { activeRole, recordAudit } = useBiis();
  const auditRef = useRef(recordAudit);
  auditRef.current = recordAudit;
  const lastLogged = useRef("");

  useEffect(() => {
    const key = `${activeRole}|${attempted}`;
    if (lastLogged.current === key) return;
    lastLogged.current = key;
    auditRef.current(
      "ACCESS_DENIED",
      attempted,
      `Blocked: ${ROLE_META[activeRole].label} attempted to open ${attempted}.`
    );
  }, [activeRole, attempted]);

  return (
    <div
      role="alert"
      className="swiss-grid-card p-10 max-w-2xl mx-auto text-center space-y-4 border-t-4 border-t-[#DC2626]"
    >
      <ShieldAlert className="w-8 h-8 text-[#DC2626] mx-auto" />
      <span className="swiss-label block">Role-based access control</span>
      <h1 className="font-display text-xl font-bold text-brand-navy">
        Access restricted for your role
      </h1>
      <p className="text-sm text-brand-muted leading-relaxed">
        {ROLE_META[activeRole].label} cannot open this page.
        {note ? ` ${note}` : ""} The attempt was recorded in the audit trail.
      </p>
      <Link
        href={defaultHomeRoute(activeRole)}
        className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider transition-colors"
      >
        Return to Home
      </Link>
    </div>
  );
}
