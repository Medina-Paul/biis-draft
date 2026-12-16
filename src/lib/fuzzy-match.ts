import type { BlotterEntry, PotentialMatch } from "./types";

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/["'`.,-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getTrigrams(text: string): Set<string> {
  const padded = `  ${text} `;
  const trigrams = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) {
    trigrams.add(padded.slice(i, i + 3));
  }
  return trigrams;
}

/**
 * Computes trigram similarity (0..1) mimicking PostgreSQL pg_trgm similarity(),
 * plus a compact-token boost so "Marco De La Cruz" strongly matches "Marco Dela Cruz"
 * and "Ricardo Santos" strongly matches 'Ricardo "Rico" Santos'.
 */
export function nameSimilarity(query: string, candidate: string): number {
  const q = normalizeText(query);
  const c = normalizeText(candidate);
  if (!q || !c || q.length < 3 || c === "unknown" || c === "[redacted]" || q === "[redacted]") return 0;

  // Compact comparison catches spacing differences like "Dela Cruz" vs "De La Cruz"
  const qCompact = q.replace(/\s+/g, "");
  const cCompact = c.replace(/\s+/g, "");
  if (qCompact === cCompact) return 1;
  if (cCompact.includes(qCompact) || qCompact.includes(cCompact)) {
    return 0.88;
  }

  // Trigram Jaccard similarity on both spaced and compact forms
  const trigramScore = (a: string, b: string) => {
    const setA = getTrigrams(a);
    const setB = getTrigrams(b);
    let intersection = 0;
    for (const item of setA) {
      if (setB.has(item)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    return union === 0 ? 0 : intersection / union;
  };

  const rawScore = trigramScore(q, c);
  const compactScore = trigramScore(qCompact, cCompact);

  // Token overlap bonus (handles nicknames like Ricardo "Rico" Santos)
  const qTokens = q.split(" ").filter((t) => t.length > 1);
  const cTokens = c.split(" ").filter((t) => t.length > 1);
  let matchedTokens = 0;
  for (const qt of qTokens) {
    if (cTokens.some((ct) => ct === qt || trigramScore(qt, ct) >= 0.45)) {
      matchedTokens++;
    }
  }
  const tokenScore = qTokens.length > 0 ? matchedTokens / qTokens.length : 0;

  return Math.max(rawScore, compactScore, tokenScore * 0.82);
}

export function findPotentialMatches(
  query: string,
  entries: BlotterEntry[],
  threshold = 0.38
): PotentialMatch[] {
  const clean = query.trim();
  if (clean.length < 3 || clean.toLowerCase() === "unknown") return [];

  const matches: PotentialMatch[] = [];
  for (const entry of entries) {
    const respScore = entry.isUnidentified
      ? 0
      : nameSimilarity(clean, entry.respondentName);
    const compScore = nameSimilarity(clean, entry.complainantName);

    if (respScore >= threshold || compScore >= threshold) {
      if (respScore >= compScore) {
        matches.push({ entry, score: respScore, matchedField: "Respondent" });
      } else {
        matches.push({ entry, score: compScore, matchedField: "Complainant" });
      }
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}

export interface RepeatRespondentSummary {
  canonicalName: string;
  variants: string[];
  entries: BlotterEntry[];
  pendingCount: number;
}

export function computeRepeatRespondents(entries: BlotterEntry[]): RepeatRespondentSummary[] {
  const clusters: RepeatRespondentSummary[] = [];

  for (const entry of entries) {
    const cleanName = entry.respondentName.trim();
    if (entry.isUnidentified || !cleanName || cleanName.toUpperCase() === "[REDACTED]") continue;

    const existing = clusters.find((cluster) =>
      nameSimilarity(entry.respondentName, cluster.canonicalName) >= 0.55
    );

    const isPending = ["Active", "Under Mediation", "CFA Issued"].includes(entry.status);

    if (existing) {
      existing.entries.push(entry);
      if (!existing.variants.includes(entry.respondentName)) {
        existing.variants.push(entry.respondentName);
      }
      if (isPending) existing.pendingCount++;
    } else {
      clusters.push({
        canonicalName: entry.respondentName,
        variants: [entry.respondentName],
        entries: [entry],
        pendingCount: isPending ? 1 : 0,
      });
    }
  }

  return clusters
    .filter((c) => c.entries.length >= 2)
    .sort((a, b) => b.entries.length - a.entries.length);
}
