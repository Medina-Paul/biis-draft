import { MALAMIG_ZONES } from "./malamig-zones";
import type { AddressParts } from "./types";

/** Controlled street / area list for structured addresses (R07). */

export const STREET_OUTSIDE = "Outside Barangay Malamig";
export const STREET_OTHER = "Other (specify)";
export const DEFAULT_BARANGAY = "Brgy. Malamig";
export const DEFAULT_CITY = "Mandaluyong";

export const STREET_OPTIONS: string[] = [
  ...MALAMIG_ZONES.filter((z) => z.type !== "outside").map((z) => z.name),
  STREET_OUTSIDE,
  STREET_OTHER,
];

/** Form state for one address. Barangay and city are only stored for "Outside Barangay Malamig". */
export interface AddressFormState {
  street: string;
  otherStreet: string;
  houseUnit: string;
  outsideBarangay: string;
  outsideCity: string;
}

export interface AddressErrors {
  street?: string;
  otherStreet?: string;
  houseUnit?: string;
  barangay?: string;
  city?: string;
}

export function emptyAddress(): AddressFormState {
  return { street: "", otherStreet: "", houseUnit: "", outsideBarangay: "", outsideCity: "" };
}

/** Returns the canonical option when the text matches one (case-insensitive), else null. */
export function matchStreetOption(text: string): string | null {
  const needle = text.trim().toLowerCase();
  if (!needle) return null;
  return STREET_OPTIONS.find((o) => o.toLowerCase() === needle) ?? null;
}

/** True when nothing has been entered in any part of the address. */
export function isAddressBlank(a: AddressFormState): boolean {
  return (
    !a.street.trim() &&
    !a.otherStreet.trim() &&
    !a.houseUnit.trim() &&
    !a.outsideBarangay.trim() &&
    !a.outsideCity.trim()
  );
}

export function validateAddress(a: AddressFormState): AddressErrors {
  const errors: AddressErrors = {};
  const matched = matchStreetOption(a.street);

  if (!a.street.trim()) errors.street = "Choose a street / area from the list.";
  else if (!matched) errors.street = "Pick a street / area from the list (type to search).";

  if (matched === STREET_OTHER && !a.otherStreet.trim()) {
    errors.otherStreet = "Enter the street name.";
  }

  if (matched === STREET_OUTSIDE) {
    if (!a.outsideBarangay.trim()) errors.barangay = "Barangay is required.";
    if (!a.outsideCity.trim()) errors.city = "City is required.";
  } else if (!a.houseUnit.trim()) {
    errors.houseUnit = "House / unit / building is required.";
  }
  return errors;
}

export function toAddressParts(a: AddressFormState): AddressParts {
  const matched = matchStreetOption(a.street);
  const isOutside = matched === STREET_OUTSIDE;
  const isOther = matched === STREET_OTHER;
  return {
    street: isOther ? a.otherStreet.trim() : matched ?? a.street.trim(),
    streetOther: isOther ? true : undefined,
    houseUnit: a.houseUnit.trim(),
    barangay: isOutside ? a.outsideBarangay.trim() : DEFAULT_BARANGAY,
    city: isOutside ? a.outsideCity.trim() : DEFAULT_CITY,
  };
}

/** Full address string used for display, print and CSV. */
export function composeAddress(parts: AddressParts): string {
  const bits: string[] = [];
  if (parts.houseUnit) bits.push(parts.houseUnit);
  if (parts.street && parts.street !== STREET_OUTSIDE) bits.push(parts.street);
  if (parts.barangay) bits.push(parts.barangay);
  if (parts.city) bits.push(parts.city);
  return bits.join(", ");
}

/** Simulated OCR output: use the list when the extracted street matches, else "Other (specify)". */
export function resolveExtractedStreet(
  extractedStreet: string,
  houseUnit: string
): AddressFormState {
  const matched = matchStreetOption(extractedStreet);
  return matched
    ? { ...emptyAddress(), street: matched, houseUnit }
    : { ...emptyAddress(), street: STREET_OTHER, otherStreet: extractedStreet, houseUnit };
}

export function addressesNeedReview(
  ...parts: (AddressParts | undefined)[]
): boolean {
  return parts.some((p) => p?.streetOther === true);
}
