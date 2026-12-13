import { STREET_OUTSIDE } from "./address";
import type { AddressParts } from "./types";

/** Masking helpers for sensitive personal data (RA 10173). */

/** "0917-000-0099" -> "0917-***-**99". Keeps the first 4 and last 2 digits. */
export function maskContact(value: string | null | undefined): string {
  if (!value) return "—";
  const totalDigits = (value.match(/\d/g) ?? []).length;
  if (totalDigits < 7) return "•••••";
  let seen = 0;
  return value.replace(/\d/g, (digit) => {
    seen += 1;
    return seen <= 4 || seen > totalDigits - 2 ? digit : "*";
  });
}

/** Hides the house / unit portion and keeps the street and barangay part. */
export function maskAddress(value: string | null | undefined): string {
  if (!value || !value.trim()) return "—";
  const parts = value.split(",").map((p) => p.trim());
  if (parts.length < 2) return "[masked address]";
  return ["[masked]", ...parts.slice(1)].join(", ");
}

/** "Unit 1408 Tower 1" -> "Unit ***". Anything else -> "House/Unit ***". */
export function maskHouseUnit(value: string): string {
  return /^unit\b/i.test(value.trim()) ? "Unit ***" : "House/Unit ***";
}

/**
 * Masks an address for display. Structured addresses keep the street / area in full and hide
 * only the house or unit part, e.g. "Dansalan Street, Unit ***". Older records, which only
 * have a full address string, use the legacy masking.
 */
export function maskEntryAddress(
  parts: AddressParts | undefined,
  full: string | null | undefined
): string {
  if (!parts) return maskAddress(full);
  const house = parts.houseUnit.trim() ? maskHouseUnit(parts.houseUnit) : "";
  const bits =
    parts.street === STREET_OUTSIDE
      ? [house, parts.barangay, parts.city]
      : [parts.street, house];
  const text = bits.filter(Boolean).join(", ");
  return text || "—";
}

export function maskAge(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return "••";
}

export const REVEAL_REASONS = ["Case handling", "Mediation", "Referral"] as const;
export type RevealReason = (typeof REVEAL_REASONS)[number];
