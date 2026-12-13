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

export function maskAge(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return "••";
}

export const REVEAL_REASONS = ["Case handling", "Mediation", "Referral"] as const;
export type RevealReason = (typeof REVEAL_REASONS)[number];
