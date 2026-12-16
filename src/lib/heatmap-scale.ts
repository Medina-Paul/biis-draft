import type { TriageTrack } from "@/lib/types";

/** De-identified map point: no names, contact numbers, addresses or narratives. */
export interface HeatPoint {
  lat: number | null;
  lng: number | null;
  withinJurisdiction: boolean;
  triageTrack: TriageTrack;
}

export interface ZoneSummaryRow {
  zoneName: string;
  count: number;
  topNature: string;
  peakWindow: string;
  lat: number;
  lng: number;
}

/**
 * Shared sequential density scale (Low -> High) used identically across the
 * heatmap gradient, numbered zone markers, legend, and Area Count Summary bars.
 */
export const DENSITY_GRADIENT_CSS =
  "linear-gradient(90deg, #FEF08A 0%, #F59E0B 35%, #EA580C 70%, #B91C1C 100%)";

export function getDensityColor(count: number, maxCount: number): string {
  if (count <= 0) return "#CBD5E1";
  const ratio = count / Math.max(maxCount, 1);
  if (ratio > 0.8) return "#B91C1C"; // High Density (deep red)
  if (ratio > 0.55) return "#DC3F22"; // Elevated (deep orange-red)
  if (ratio > 0.3) return "#EA7317"; // Moderate (orange)
  return "#D99B16"; // Low (warm gold-amber, legible with white text)
}
