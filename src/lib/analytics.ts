import { isInactiveCaseStatus, type AddressParts, type BlotterEntry, type ThresholdRule } from "./types";
import { COMPLAINT_CATEGORIES, MALAMIG_ZONES } from "./malamig-zones";

/** Descriptive counts of recorded incidents only. */

// ---------- Time-of-day pattern (4-hour buckets) ----------

export const TIME_BUCKETS = [
  "00:00–03:59",
  "04:00–07:59",
  "08:00–11:59",
  "12:00–15:59",
  "16:00–19:59",
  "20:00–23:59",
] as const;

export function timeBucketIndex(time: string): number {
  const hour = Number.parseInt((time ?? "").split(":")[0] ?? "", 10);
  if (Number.isNaN(hour) || hour < 0 || hour > 23) return -1;
  return Math.floor(hour / 4);
}

export function computeTimeOfDay(entries: BlotterEntry[]): { label: string; count: number }[] {
  const counts = TIME_BUCKETS.map(() => 0);
  for (const e of entries) {
    const idx = timeBucketIndex(e.incidentTime);
    if (idx >= 0) counts[idx] += 1;
  }
  return TIME_BUCKETS.map((label, i) => ({ label, count: counts[i] }));
}

// ---------- Data quality (plan risk R07) ----------

export const PROVISIONAL_THRESHOLD_PERCENT = 10;

export interface QualityIssue {
  entry: BlotterEntry;
  problems: string[];
}

export interface DataQualityResult {
  total: number;
  issues: QualityIssue[];
  percent: number;
  provisional: boolean;
}

const CATEGORY_LIST = COMPLAINT_CATEGORIES as readonly string[];

function recordProblems(e: BlotterEntry): string[] {
  const problems: string[] = [];
  const category = (e.natureOfComplaint ?? "").trim();
  const zone = (e.locationZone ?? "").trim();

  if (!category) problems.push("Missing category");
  else if (!CATEGORY_LIST.includes(category)) problems.push("Category not in controlled list");

  if (!zone) {
    problems.push("Missing location zone");
  } else {
    const zoneDef = MALAMIG_ZONES.find((z) => z.name === zone);
    if (!zoneDef) problems.push("Zone not in controlled list");
    else if (e.withinJurisdiction && zoneDef.type === "outside")
      problems.push("Zone inconsistent with jurisdiction");
    else if (!e.withinJurisdiction && zoneDef.type !== "outside")
      problems.push("Zone inconsistent with jurisdiction");
  }
  // Structured addresses: a missing street or an unlisted street ("Other") counts as inconsistent.
  const addressParts: [string, AddressParts | undefined][] = [
    ["Complainant address", e.complainantAddressParts],
    ["Respondent address", e.respondentAddressParts],
    ["Place of incident", e.placeOfIncidentParts],
  ];
  let reviewFlagged = false;
  for (const [label, parts] of addressParts) {
    if (!parts) continue; // older records keep their full address string and are not penalised
    if (!parts.street.trim()) problems.push(`${label}: missing street`);
    else if (parts.streetOther && e.addressNeedsReview !== false) {
      problems.push(`${label}: address needs review`);
      reviewFlagged = true;
    }
  }
  if (e.addressNeedsReview && !reviewFlagged) problems.push("Address needs review");
  return problems;
}

/** Share of verified records with a missing or inconsistent category or location. */
export function assessDataQuality(entries: BlotterEntry[]): DataQualityResult {
  const considered = entries.filter((e) => !isInactiveCaseStatus(e.status));
  const issues: QualityIssue[] = [];
  for (const entry of considered) {
    const problems = recordProblems(entry);
    if (problems.length > 0) issues.push({ entry, problems });
  }
  const total = considered.length;
  const percent = total === 0 ? 0 : Math.round((issues.length / total) * 1000) / 10;
  return { total, issues, percent, provisional: percent > PROVISIONAL_THRESHOLD_PERCENT };
}

// ---------- Rule-based threshold flags ----------

export interface ThresholdFlag {
  zone: string;
  count: number;
}

/**
 * Zones with at least `rule.count` incidents inside the last `rule.days` days (up to today).
 * This is a count rule set by the Barangay Captain. It does not estimate future incidents.
 */
export function computeThresholdFlags(
  entries: BlotterEntry[],
  rule: ThresholdRule,
  now: Date = new Date()
): ThresholdFlag[] {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - rule.days);
  const from = cutoff.toLocaleDateString("en-CA");
  const to = now.toLocaleDateString("en-CA");

  const perZone = new Map<string, number>();
  for (const e of entries) {
    if (isInactiveCaseStatus(e.status) || !e.withinJurisdiction) continue;
    if (e.incidentDate < from || e.incidentDate > to) continue;
    perZone.set(e.locationZone, (perZone.get(e.locationZone) ?? 0) + 1);
  }

  return Array.from(perZone.entries())
    .filter(([, count]) => count >= rule.count)
    .map(([zone, count]) => ({ zone, count }))
    .sort((a, b) => b.count - a.count);
}
