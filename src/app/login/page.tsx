"use client";

import React, { Suspense, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Lock, ShieldCheck, AlertCircle, Loader2, Eye, EyeOff, CheckCircle2, Mail } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { BARANGAY_INFO } from "@/lib/malamig-zones";
import { defaultHomeRoute } from "@/lib/permissions";
import type { UserRole } from "@/lib/types";

function getSafeRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw.startsWith("/login")) return "/";
  return raw;
}

function LoginForm() {
  const searchParams = useSearchParams();
  const redirectTo = getSafeRedirect(
    searchParams.get("redirectTo") || searchParams.get("callbackUrl")
  );
  const idleSignedOut = searchParams.get("reason") === "idle";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotMode, setForgotMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Enter your official staff email address.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await authClient.requestPasswordReset({
        email: cleanEmail,
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (res.error) {
        setError(res.error.message || "Could not send password reset email.");
      } else {
        setResetSent(true);
      }
    } catch {
      setError("Unable to send reset request right now.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError("Enter both your official email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await authClient.signIn.email({
        email: cleanEmail,
        password,
      });

      if (result.error) {
        fetch("/api/auth-events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: "LOGIN_FAILED", email: cleanEmail }),
        }).catch(() => {});

        setError(
          result.error.message ||
            "Invalid email or password. Please verify your credentials."
        );
        setSubmitting(false);
        return;
      }

      // Verify the user has an active BIIS staff profile before entering the workspace
      const meRes = await fetch("/api/me", { cache: "no-store" });
      const meData = (await meRes.json()) as {
        ok?: boolean;
        error?: string;
        user?: { role: UserRole };
      };

      if (!meRes.ok || !meData.ok) {
        await authClient.signOut();
        setError(
          meData.error ||
            "Your account is not authorized for BIIS access. Contact the Barangay Captain."
        );
        setSubmitting(false);
        return;
      }

      await fetch("/api/auth-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "LOGIN_SUCCESS", email: cleanEmail }),
      }).catch(() => {});

      const target =
        redirectTo === "/" && meData.user?.role
          ? defaultHomeRoute(meData.user.role)
          : redirectTo;
      window.location.href = target;
    } catch (err) {
      fetch("/api/auth-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "LOGIN_FAILED", email: cleanEmail }),
      }).catch(() => {});

      const msg =
        err && typeof err === "object" && "message" in err && typeof err.message === "string"
          ? err.message
          : "";
      setError(
        msg && !/failed to fetch/i.test(msg)
          ? msg
          : "Invalid email or password. Please verify your credentials."
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-gray flex flex-col lg:flex-row">
      {/* Left Branded Panel */}
      <div className="relative lg:w-1/2 min-h-[260px] lg:min-h-screen bg-brand-navy text-white flex flex-col justify-between overflow-hidden">
        <Image
          src="/brand/building.jpg"
          alt="Barangay Malamig Hall, City of Mandaluyong"
          fill
          priority
          className="object-cover opacity-25"
        />
        <div className="relative z-10 p-8 lg:p-12 flex items-center gap-3.5">
          <Image
            src="/brand/seal.png"
            width={52}
            height={52}
            alt="Barangay Malamig official seal"
            className="shrink-0"
          />
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-brand-gold font-semibold">
              City of Mandaluyong
            </p>
            <h1 className="font-display text-xl font-bold tracking-tight">
              {BARANGAY_INFO.name}
            </h1>
          </div>
        </div>

        <div className="relative z-10 p-8 lg:p-12 space-y-4 max-w-xl">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] font-bold bg-white/10 text-brand-gold border border-white/20">
            <Lock className="w-3 h-3" />
            Internal Administrative Portal
          </span>
          <h2 className="font-display text-2xl lg:text-3xl font-bold leading-tight">
            Barangay Incident Intelligence System (BIIS)
          </h2>
          <p className="text-sm text-white/80 leading-relaxed">
            Authorized access only for Barangay Malamig Desk Officers, Lupon Secretary,
            Bantay Bayan Chief, and the Punong Barangay. All logins, record views,
            sensitive-field reveals, and exports are logged under RA 10173 (Data Privacy Act).
          </p>
        </div>

        <div className="relative z-10 px-8 lg:px-12 py-6 border-t border-white/15 text-[11px] text-white/75 flex flex-wrap items-center justify-between gap-2">
          <span>555 Cresta Circle, Makiling St., Brgy. Malamig</span>
          <span className="tabular-nums">Brgy: {BARANGAY_INFO.phones.join(" / ")}</span>
        </div>
      </div>

      {/* Right Login Card */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md swiss-grid-card p-8 border-t-4 border-t-brand-royal space-y-6 bg-white">
          <div className="space-y-1.5">
            <span className="swiss-label text-brand-royal flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              {forgotMode ? "Account Recovery" : "Role-Based Staff Authentication"}
            </span>
            <h2 className="font-display text-2xl font-bold text-brand-navy">
              {forgotMode ? "Reset BIIS Password" : "Sign in to BIIS"}
            </h2>
            <p className="text-xs text-brand-muted leading-relaxed">
              {forgotMode
                ? "Enter your official Barangay Malamig email to receive a password reset link."
                : "Use your Barangay Malamig staff credentials provisioned by the Barangay Captain."}
            </p>
          </div>

          {idleSignedOut && !error && (
            <div
              role="status"
              className="p-3.5 bg-[#FEF6E7] border border-[#D97706] text-xs text-[#92400E] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
              <span>
                You were signed out due to inactivity (RA 10173 workstation security policy).
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3.5 bg-[#FEF2F2] border border-[#DC2626] text-xs text-[#991B1B] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{error}</span>
            </div>
          )}

          {forgotMode ? (
            resetSent ? (
              <div className="space-y-4">
                <div className="p-3.5 bg-[#F0FDF4] border border-[#16A34A] text-xs text-[#15803D] flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    If an account matches <strong>{email}</strong>, a password reset link has been
                    sent via Neon Auth.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setForgotMode(false);
                    setResetSent(false);
                    setError(null);
                  }}
                  className="w-full h-10 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider"
                >
                  Back to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="reset-email"
                    className="block text-xs font-bold uppercase tracking-wider text-brand-navy"
                  >
                    Staff Email for Recovery
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@malamig.gov.ph"
                    disabled={submitting}
                    className="w-full h-10 px-3 text-sm bg-white border border-brand-rule text-brand-navy focus:outline-none focus:border-brand-royal"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-10 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Sending reset link...
                    </>
                  ) : (
                    <>
                      <Mail className="w-3.5 h-3.5" />
                      Send Reset Link
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForgotMode(false);
                    setError(null);
                  }}
                  className="w-full text-xs text-brand-royal hover:underline"
                >
                  Back to Sign In
                </button>
              </form>
            )
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="block text-xs font-bold uppercase tracking-wider text-brand-navy"
              >
                Staff Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@malamig.gov.ph"
                disabled={submitting}
                className="w-full h-10 px-3 text-sm bg-white border border-brand-rule text-brand-navy focus:outline-none focus:border-brand-royal disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-bold uppercase tracking-wider text-brand-navy"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  disabled={submitting}
                  className="w-full h-10 pl-3 pr-10 text-sm bg-white border border-brand-rule text-brand-navy focus:outline-none focus:border-brand-royal disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-muted hover:text-brand-navy"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  setForgotMode(true);
                  setError(null);
                }}
                className="text-xs text-brand-royal hover:underline"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Verifying credentials...
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  Sign In
                </>
              )}
            </button>
          </form>
          )}

          <div className="pt-4 border-t border-brand-rule text-[11px] text-brand-muted space-y-1">
            <p className="font-semibold text-brand-navy">Need an account or password reset?</p>
            <p>
              Public registration is disabled. Contact the Punong Barangay / System Administrator
              to provision or update your staff access.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-brand-gray flex items-center justify-center text-xs text-brand-muted">
          Loading sign-in...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
