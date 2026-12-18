"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutGrid,
  FilePlus2,
  FolderSearch,
  MapPin,
  ShieldCheck,
  Menu,
  X,
  Phone,
  Plus,
  LogOut,
  KeyRound,
} from "lucide-react";
import { BARANGAY_INFO } from "@/lib/malamig-zones";
import { ROLE_META, useBiis } from "./BiisProvider";
import { AccessRestricted } from "./AccessRestricted";
import { IdleSessionGuard } from "./IdleSessionGuard";
import { authClient } from "@/lib/auth/client";
import { can, defaultHomeRoute, routeCapability, type Capability } from "@/lib/permissions";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresHeatmap?: boolean;
  capability?: Capability;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Overview", href: "/", icon: LayoutGrid, capability: "overview" },
  { label: "Encode Blotter", href: "/blotter/new", icon: FilePlus2, capability: "encode" },
  { label: "Blotter Records", href: "/blotter", icon: FolderSearch, capability: "registry" },
  { label: "Hotspot Map", href: "/heatmap", icon: MapPin, requiresHeatmap: true, capability: "heatmap" },
  { label: "Admin", href: "/admin", icon: ShieldCheck, capability: "admin" },
];

function getPageTitle(pathname: string) {
  if (pathname === "/") return "Overview";
  if (pathname === "/blotter/new") return "Encode Blotter";
  if (pathname.startsWith("/blotter/")) return "Blotter Record";
  if (pathname === "/blotter") return "Blotter Records";
  if (pathname === "/heatmap") return "Hotspot Map";
  if (pathname === "/admin") return "Administration";
  return "Barangay Blotter Management System";
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { settings, activeRole, currentUser, signOut, recordAudit, hydrated } = useBiis();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [curPw, setCurPw] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwDone, setPwDone] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwDone(false);
    if (nextPw.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    setPwSaving(true);
    try {
      const res = await authClient.changePassword({
        currentPassword: curPw,
        newPassword: nextPw,
        revokeOtherSessions: true,
      });
      if (res.error) {
        setPwError(res.error.message || "Current password is incorrect.");
      } else {
        recordAudit(
          "PASSWORD_CHANGED",
          currentUser?.email ?? "account",
          "Staff member changed their own password and revoked other sessions."
        );
        setPwDone(true);
        setCurPw("");
        setNextPw("");
      }
    } catch {
      setPwError("Unable to update password right now.");
    } finally {
      setPwSaving(false);
    }
  };

  const requiredCapability = routeCapability(pathname);
  const routeAllowed = !requiredCapability || can(activeRole, requiredCapability);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.capability || can(activeRole, item.capability)
  );

  // Non-Captain roles visiting root "/" automatically land on their own home page
  useEffect(() => {
    if (!hydrated || !currentUser) return;
    if (pathname === "/" && !can(activeRole, "overview")) {
      router.replace(defaultHomeRoute(activeRole));
    }
  }, [hydrated, currentUser, pathname, activeRole, router]);
  const [clock, setClock] = useState<string>("");

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClock(
        now.toLocaleString("en-PH", {
          weekday: "short",
          month: "short",
          day: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        })
      );
    };
    updateClock();
    const id = setInterval(updateClock, 30000);
    return () => clearInterval(id);
  }, []);

  const pageTitle = getPageTitle(pathname);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/blotter") return pathname === "/blotter" || (pathname.startsWith("/blotter/") && pathname !== "/blotter/new");
    return pathname === href;
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-brand-navy text-white select-none">
      {/* Identity Header */}
      <div className="px-5 py-5 border-b border-white/15 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Image
            src="/brand/seal.png"
            width={38}
            height={38}
            alt="Barangay Malamig seal"
            className="shrink-0"
          />
          <div>
            <h1 className="font-display text-base font-bold leading-tight tracking-tight text-white">
              {BARANGAY_INFO.name}
            </h1>
            <p className="text-[11px] text-white/70 leading-snug">
              Mandaluyong
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-white/75 hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          const disabledByCaptain = item.requiresHeatmap && !settings.heatmapEnabled;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`group flex items-center justify-between px-3 py-2.5 text-sm rounded-md transition-colors ${
                active
                  ? "bg-brand-royal text-white font-semibold"
                  : "text-white/80 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {disabledByCaptain && (
                <span className="text-[9px] uppercase px-1.5 py-0.5 bg-white/15 text-white/80 rounded">
                  Off
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Authenticated Staff Session */}
      <div className="px-4 py-3.5 border-t border-white/15 bg-white/5 space-y-2.5">
        <div>
          <p className="text-xs font-bold text-white leading-snug truncate">
            {currentUser ? currentUser.fullName : "Loading..."}
          </p>
          <p className="text-[11px] text-brand-gold/90 leading-snug truncate">
            {currentUser ? ROLE_META[activeRole].label : ""}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowChangePw(true);
              setPwError(null);
              setPwDone(false);
            }}
            className="h-8 px-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[10px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1 transition-colors"
          >
            <KeyRound className="w-3 h-3" />
            Password
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true);
              await signOut();
            }}
            className="h-8 px-2 bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[10px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-60"
          >
            <LogOut className="w-3 h-3" />
            {signingOut ? "..." : "Sign Out"}
          </button>
        </div>
      </div>

      {/* Barangay Hall Footer Metadata */}
      <div className="px-5 pt-3.5 pb-7 border-t border-white/15 text-[11px] text-white/80 space-y-1">
        <p className="text-white font-medium leading-snug">
          555 Cresta Circle, Makiling St.
        </p>
        <p className="flex items-center gap-1.5 text-[10px] tabular-nums">
          <Phone className="w-3 h-3 text-brand-gold" />
          Brgy: {BARANGAY_INFO.phones.join(" / ")}
        </p>
        <p className="text-[10px] tabular-nums text-[#F4B6CA]">
          PNP Mandaluyong: {BARANGAY_INFO.pnpHotline}
        </p>
      </div>
    </div>
  );

  if (pathname === "/login" || pathname === "/reset-password") {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex bg-brand-gray text-brand-navy">
      <IdleSessionGuard active={Boolean(currentUser)} />
      {/* Desktop Fixed Rail */}
      <aside className="hidden lg:block w-[264px] shrink-0 fixed inset-y-0 left-0 z-30 no-print border-r border-brand-navy">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-[264px] flex flex-col min-w-0">
        <div className="sticky top-0 z-20 no-print">
        {/* Top Utility Bar */}
        <header className="h-14 bg-white border-b border-brand-rule px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 border border-brand-rule text-brand-navy hover:bg-brand-gray"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="font-display text-sm sm:text-base font-bold text-brand-navy truncate">
              {pathname === "/" && (!hydrated || !can(activeRole, "overview")) ? "" : pageTitle}
            </h2>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline-block text-[11px] text-brand-muted tabular-nums">
              {clock || "Mandaluyong, PH"}
            </span>
            {hydrated && currentUser && pathname !== "/blotter/new" && can(activeRole, "encode") && (
              <Link
                href="/blotter/new"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Encode Blotter</span>
                <span className="sm:hidden">Encode</span>
              </Link>
            )}
          </div>
        </header>
        </div>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {!hydrated || (pathname === "/" && currentUser && !can(activeRole, "overview")) ? (
            <div className="swiss-grid-card p-8 text-xs text-brand-muted">Loading workspace...</div>
          ) : routeAllowed ? (
            children
          ) : (
            <AccessRestricted attempted={pathname} />
          )}
        </main>
      </div>
      {/* Change Password Modal */}
      {showChangePw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print">
          <div
            className="absolute inset-0 bg-black/55"
            onClick={() => setShowChangePw(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="change-pw-title"
            className="relative bg-white w-full max-w-md border-t-4 border-t-brand-royal border border-brand-rule p-6 space-y-4 z-10"
          >
            <h3 id="change-pw-title" className="font-display text-base font-bold text-brand-navy">
              Change Staff Password
            </h3>
            {pwError && (
              <p className="p-2.5 bg-[#FEF2F2] border border-[#DC2626] text-xs text-[#991B1B]">
                {pwError}
              </p>
            )}
            {pwDone && (
              <p className="p-2.5 bg-[#F0FDF4] border border-[#16A34A] text-xs text-[#15803D]">
                Password updated successfully. Other active sessions have been signed out.
              </p>
            )}
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label htmlFor="cur-pw" className="swiss-label block mb-1">
                  Current Password
                </label>
                <input
                  id="cur-pw"
                  type="password"
                  required
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  className="w-full h-9 px-3 bg-white border border-brand-rule text-xs"
                />
              </div>
              <div>
                <label htmlFor="next-pw" className="swiss-label block mb-1">
                  New Password (min. 8 characters)
                </label>
                <input
                  id="next-pw"
                  type="password"
                  required
                  minLength={8}
                  value={nextPw}
                  onChange={(e) => setNextPw(e.target.value)}
                  className="w-full h-9 px-3 bg-white border border-brand-rule text-xs"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChangePw(false)}
                  className="h-9 px-3.5 bg-white border border-brand-rule text-xs font-bold uppercase tracking-wider text-brand-muted"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={pwSaving}
                  className="h-9 px-4 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider disabled:opacity-60"
                >
                  {pwSaving ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
