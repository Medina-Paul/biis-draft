"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { authClient } from "@/lib/auth/client";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError("Reset token is missing or expired. Request a new password reset link from Sign In.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await authClient.resetPassword({
        newPassword: password,
        token,
      });
      if (res.error) {
        setError(res.error.message || "Could not reset password. The link may have expired.");
        setSubmitting(false);
        return;
      }
      setDone(true);
    } catch {
      setError("Unable to reset password right now.");
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-gray flex items-center justify-center p-6">
      <div className="w-full max-w-md swiss-grid-card p-8 border-t-4 border-t-brand-royal bg-white space-y-6">
        <div className="flex items-center gap-3 pb-4 border-b border-brand-rule">
          <Image src="/brand/seal.png" width={40} height={40} alt="Barangay Malamig seal" />
          <div>
            <span className="swiss-label text-brand-royal">
              Barangay Blotter Management System Account Recovery
            </span>
            <h1 className="font-display text-lg font-bold text-brand-navy">Set New Password</h1>
          </div>
        </div>

        {done ? (
          <div className="space-y-4">
            <div className="p-4 bg-[#F0FDF4] border border-[#16A34A] text-xs text-[#15803D] flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Your password has been updated. You can now sign in with your new password.</span>
            </div>
            <Link
              href="/login"
              className="w-full h-10 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center"
            >
              Return to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 bg-[#FEF2F2] border border-[#DC2626] text-xs text-[#991B1B] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="new-pw" className="block text-xs font-bold uppercase tracking-wider text-brand-navy">
                New Password
              </label>
              <input
                id="new-pw"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full h-10 px-3 text-sm bg-white border border-brand-rule"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="confirm-pw" className="block text-xs font-bold uppercase tracking-wider text-brand-navy">
                Confirm New Password
              </label>
              <input
                id="confirm-pw"
                type="password"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full h-10 px-3 text-sm bg-white border border-brand-rule"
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
                  Updating...
                </>
              ) : (
                <>
                  <KeyRound className="w-3.5 h-3.5" />
                  Reset Password
                </>
              )}
            </button>

            <div className="text-center">
              <Link href="/login" className="text-xs text-brand-royal hover:underline">
                Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-brand-gray flex items-center justify-center text-xs text-brand-muted">
          Loading...
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
