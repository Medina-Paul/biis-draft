"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  FilePlus2,
  FolderSearch,
  MapPin,
  ShieldCheck,
  Menu,
  X,
  Phone,
  Lock,
  Plus,
} from "lucide-react";
import { BARANGAY_INFO } from "@/lib/malamig-zones";
import { ROLE_META, useBiis } from "./BiisProvider";
import { AccessRestricted } from "./AccessRestricted";
import { can, routeCapability, type Capability } from "@/lib/permissions";
import type { UserRole } from "@/lib/types";

interface NavItem {
  index: string;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresHeatmap?: boolean;
  capability?: Capability;
}

const NAV_ITEMS: NavItem[] = [
  { index: "01", label: "Overview", href: "/", icon: LayoutGrid },
  { index: "02", label: "Encode Blotter", href: "/blotter/new", icon: FilePlus2, capability: "encode" },
  { index: "03", label: "Blotter Registry", href: "/blotter", icon: FolderSearch, capability: "registry" },
  { index: "04", label: "Hotspot Map", href: "/heatmap", icon: MapPin, requiresHeatmap: true, capability: "heatmap" },
  { index: "05", label: "Admin & Audit", href: "/admin", icon: ShieldCheck, capability: "admin" },
];

function getPageMeta(pathname: string) {
  if (pathname === "/") return { index: "01", title: "Operational Overview & Monthly Summary" };
  if (pathname === "/blotter/new") return { index: "02", title: "Encode Physical Blotter Form" };
  if (pathname.startsWith("/blotter/")) return { index: "03", title: "Blotter Record Detail & Triage" };
  if (pathname === "/blotter") return { index: "03", title: "Blotter Registry & Potential Match Search" };
  if (pathname === "/heatmap") return { index: "04", title: "Barangay Malamig Incident Hotspot Map" };
  if (pathname === "/admin") return { index: "05", title: "Administration, Controls & RA 10173 Audit" };
  return { index: "00", title: "BIIS Admin Console" };
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { settings, activeRole, setActiveRole, hydrated } = useBiis();
  const [mobileOpen, setMobileOpen] = useState(false);

  const requiredCapability = routeCapability(pathname);
  const routeAllowed = !requiredCapability || can(activeRole, requiredCapability);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.capability || can(activeRole, item.capability)
  );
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

  const meta = getPageMeta(pathname);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/blotter") return pathname === "/blotter" || (pathname.startsWith("/blotter/") && pathname !== "/blotter/new");
    return pathname === href;
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-brand-navy text-white select-none">
      {/* Identity Header */}
      <div className="px-5 pt-6 pb-5 border-b border-white/15">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <Image
              src="/brand/seal.png"
              width={40}
              height={40}
              alt="Barangay Malamig seal"
              className="shrink-0"
            />
            <div>
              <p className="text-[10px] uppercase tracking-[0.18em] text-brand-gold font-semibold">
                City of Mandaluyong
              </p>
              <h1 className="font-display text-base font-bold leading-tight tracking-tight text-white">
                {BARANGAY_INFO.name}
              </h1>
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

        <div className="mt-4 pt-3 border-t border-white/15 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold tracking-[0.14em] text-white">
              BIIS // ADMIN
            </p>
            <p className="text-[11px] text-white/80 leading-snug mt-0.5">
              Private Blotter Intelligence
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] uppercase tracking-wider bg-white/10 text-brand-gold border border-white/20">
            <Lock className="w-2.5 h-2.5" />
            Internal
          </span>
        </div>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
        <p className="px-2 pb-2 text-[10px] uppercase tracking-[0.16em] text-white/80">
          Modules
        </p>
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          const disabledByCaptain = item.requiresHeatmap && !settings.heatmapEnabled;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`group flex items-center justify-between px-3 py-2.5 text-sm transition-colors border-l-4 ${
                active
                  ? "bg-brand-royal text-white border-brand-gold font-semibold"
                  : "border-transparent text-white/80 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <span className="text-[11px] opacity-80 tabular-nums">
                  {item.index}
                </span>
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {disabledByCaptain && (
                <span className="text-[9px] uppercase px-1.5 py-0.5 bg-white/15 text-white/80">
                  Off
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* UI Role Preview Switcher (Pre-Auth) */}
      <div className="px-4 py-3.5 border-t border-white/15 bg-white/5">
        <label
          htmlFor="role-preview-select"
          className="block text-[10px] uppercase tracking-[0.15em] text-brand-gold mb-1.5"
        >
          Role View (UI Preview)
        </label>
        <select
          id="role-preview-select"
          value={activeRole}
          onChange={(e) => setActiveRole(e.target.value as UserRole)}
          className="w-full bg-brand-navy text-white text-xs font-medium px-2.5 py-2 border border-white/25 focus:outline-none focus:border-brand-gold"
        >
          {(Object.keys(ROLE_META) as UserRole[]).map((role) => (
            <option key={role} value={role}>
              {ROLE_META[role].label}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-[11px] text-white/80 leading-snug">
          Active: <span className="text-white">{ROLE_META[activeRole].actorName}</span>
        </p>
        <p className="mt-1.5 text-[11px] text-white/80 leading-snug">
          Role switcher is a demo control. Production uses authenticated accounts.
        </p>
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

  return (
    <div className="min-h-screen flex bg-brand-gray text-brand-navy">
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
        {/* Persistent mock-data notice */}
        <div
          role="note"
          className="bg-brand-gray border-b border-brand-rule px-4 lg:px-8 py-1 text-[11px] text-brand-muted"
        >
          <span className="font-bold text-brand-navy">MOCK DATA:</span> development and testing
          only. No live barangay records.
        </div>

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
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-xs font-bold px-2 py-0.5 bg-brand-navy text-white tabular-nums shrink-0">
                {meta.index}
              </span>
              <h2 className="font-display text-sm sm:text-base font-bold text-brand-navy truncate">
                {meta.title}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline-block text-[11px] text-brand-muted tabular-nums pr-3 border-r border-brand-rule">
              {clock || "Mandaluyong, PH"}
            </span>
            <span className="hidden sm:inline-flex items-center px-2 py-1 text-[10px] font-bold uppercase tracking-wider bg-brand-gray text-brand-navy border border-brand-rule tabular-nums">
              {ROLE_META[activeRole].short}
            </span>
            {pathname !== "/blotter/new" && can(activeRole, "encode") && (
              <Link
                href="/blotter/new"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-royal hover:bg-brand-navy text-white text-xs font-bold uppercase tracking-wider transition-colors"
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
          {!hydrated ? (
            <div className="swiss-grid-card p-8 text-xs text-brand-muted">Loading workspace...</div>
          ) : routeAllowed ? (
            children
          ) : (
            <AccessRestricted attempted={pathname} />
          )}
        </main>

        <footer className="no-print px-4 sm:px-6 lg:px-8 pb-4 max-w-[1440px] w-full mx-auto text-[11px] text-brand-muted">
          <a
            href="https://upload.wikimedia.org/wikipedia/commons/b/bf/09164jfBarangays_Malamig_Barangka_Ibaba_Itaas_Drive_Boni_Avenue_Mandaluyong_Cityfvf_25.jpg?utm_source=commons.wikimedia.org&utm_campaign=index&utm_content=original"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-brand-royal"
          >
            Building Photo Reference: Barangay Malamig, Mandaluyong (Wikimedia Commons)
          </a>
        </footer>
      </div>
    </div>
  );
}
