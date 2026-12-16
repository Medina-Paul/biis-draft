"use client";

import React, { useEffect, useRef, useState } from "react";
import { Clock, LogOut, ShieldAlert } from "lucide-react";
import { authClient } from "@/lib/auth/client";

const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes
const WARNING_WINDOW_MS = 60 * 1000; // Warn during final 60 seconds

export function IdleSessionGuard({ active }: { active: boolean }) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const signingOutRef = useRef<boolean>(false);

  useEffect(() => {
    if (!active) return;

    const resetActivity = () => {
      lastActivityRef.current = Date.now();
      setSecondsLeft(null);
    };

    const events: (keyof WindowEventMap)[] = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
    ];
    events.forEach((ev) => window.addEventListener(ev, resetActivity, { passive: true }));

    const interval = window.setInterval(async () => {
      if (signingOutRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = IDLE_TIMEOUT_MS - elapsed;

      if (remaining <= 0) {
        signingOutRef.current = true;
        await fetch("/api/auth-events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: "LOGOUT" }),
        }).catch(() => {});
        await authClient.signOut().catch(() => {});
        window.location.href = "/login?reason=idle";
      } else if (remaining <= WARNING_WINDOW_MS) {
        setSecondsLeft(Math.ceil(remaining / 1000));
      } else {
        setSecondsLeft(null);
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetActivity));
      window.clearInterval(interval);
    };
  }, [active]);

  if (!active || secondsLeft === null) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 no-print">
      <div className="absolute inset-0 bg-black/55" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-timeout-title"
        className="relative bg-white w-full max-w-md border-t-4 border-t-[#D97706] border border-brand-rule p-6 space-y-4 z-10 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-6 h-6 text-[#D97706] shrink-0 mt-0.5" />
          <div>
            <span className="swiss-label text-[#B45309]">RA 10173 Desk Security</span>
            <h3 id="idle-timeout-title" className="font-display text-base font-bold text-brand-navy mt-0.5">
              Session expiring due to inactivity
            </h3>
          </div>
        </div>
        <p className="text-xs text-brand-muted leading-relaxed">
          To protect barangay blotter records on shared workstations, you will be automatically
          signed out in{" "}
          <strong className="text-brand-navy tabular-nums">{secondsLeft}s</strong>.
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={async () => {
              signingOutRef.current = true;
              await authClient.signOut().catch(() => {});
              window.location.href = "/login?reason=idle";
            }}
            className="h-9 px-3.5 bg-white border border-brand-rule text-xs font-bold uppercase tracking-wider text-brand-muted hover:text-brand-navy inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out Now
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              lastActivityRef.current = Date.now();
              setSecondsLeft(null);
            }}
            className="h-9 px-4 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
          >
            <Clock className="w-3.5 h-3.5" />
            Stay Signed In
          </button>
        </div>
      </div>
    </div>
  );
}
