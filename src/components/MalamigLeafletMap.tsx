"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet.heat";
import { RotateCcw } from "lucide-react";
import { BARANGAY_INFO, MALAMIG_ZONES } from "@/lib/malamig-zones";
import {
  DENSITY_GRADIENT_CSS,
  getDensityColor,
  type HeatPoint,
  type ZoneSummaryRow,
} from "@/lib/heatmap-scale";

export type { HeatPoint, ZoneSummaryRow };

/** Approximate Barangay Malamig perimeter enclosing all 7 operational zones. */
const MALAMIG_BOUNDARY: [number, number][] = [
  [14.5779, 121.0408],
  [14.5777, 121.0456],
  [14.576, 121.0496],
  [14.5732, 121.0518],
  [14.5712, 121.0504],
  [14.5718, 121.0446],
  [14.5732, 121.0416],
  [14.5758, 121.0404],
];

const DEFAULT_CENTER: [number, number] = [14.5748, 121.0458];
const DEFAULT_ZOOM = 16;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface Props {
  entries: HeatPoint[];
  zoneSummaries: ZoneSummaryRow[];
  showHeat: boolean;
  showMarkers: boolean;
  hoveredZone: string | null;
  selectedZone: string | null;
  onHoverZone: (zoneName: string | null) => void;
  onSelectZone: (zoneName: string | null) => void;
}

export default function MalamigLeafletMap({
  entries,
  zoneSummaries,
  showHeat,
  showMarkers,
  hoveredZone,
  selectedZone,
  onHoverZone,
  onSelectZone,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const heatLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByZoneRef = useRef<Map<string, L.Marker>>(new Map());
  const onHoverRef = useRef(onHoverZone);
  const onSelectRef = useRef(onSelectZone);

  onHoverRef.current = onHoverZone;
  onSelectRef.current = onSelectZone;

  // Initialize Leaflet map once with muted OpenStreetMap basemap, boundary & Barangay Hall pin
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      minZoom: 14,
      maxZoom: 19,
      zoomControl: true,
    });

    // Free OpenStreetMap standard tiles (muted via .leaflet-tile-pane in globals.css so incident data stands out)
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    // Barangay Malamig boundary outline + subtle fill
    L.polygon(MALAMIG_BOUNDARY, {
      color: "#17245D",
      weight: 1.75,
      opacity: 0.7,
      dashArray: "5 4",
      fillColor: "#17245D",
      fillOpacity: 0.035,
      interactive: false,
    }).addTo(map);

    heatLayerGroupRef.current = L.layerGroup().addTo(map);
    markerLayerGroupRef.current = L.layerGroup().addTo(map);

    // Distinct Barangay Hall navy pin + compact label
    const hallIcon = L.divIcon({
      className: "biis-hall-pin",
      html: `<div style="display:inline-flex;align-items:center;gap:5px;transform:translate(-9px,-9px);pointer-events:auto;">
        <span style="width:16px;height:16px;border-radius:9999px;background:#17245D;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(23,36,93,0.35);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
          <span style="width:5px;height:5px;border-radius:9999px;background:#F5C242;"></span>
        </span>
        <span style="background:#17245D;color:#FFFFFF;font-family:Inter,sans-serif;font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;white-space:nowrap;box-shadow:0 1px 4px rgba(15,23,42,0.22);border:1px solid rgba(255,255,255,0.25);">Barangay Hall</span>
      </div>`,
      iconSize: [18, 18],
      iconAnchor: [0, 0],
    });

    const hallMarker = L.marker(
      [BARANGAY_INFO.hallCoords.lat, BARANGAY_INFO.hallCoords.lng],
      { icon: hallIcon, zIndexOffset: 200 }
    ).addTo(map);

    hallMarker.bindTooltip(
      `<div style="font-family:Inter,sans-serif;font-size:12px;">
        <div style="font-weight:700;color:#17245D;">Barangay Malamig Hall</div>
        <div style="font-size:11px;color:#5B668F;margin-top:2px;">555 Cresta Circle, Makiling St.</div>
      </div>`,
      { direction: "top", offset: [0, -10], className: "biis-map-tooltip" }
    );

    mapRef.current = map;

    // Keep map canvas sized cleanly across viewport transitions
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      heatLayerGroupRef.current = null;
      markerLayerGroupRef.current = null;
      markersByZoneRef.current.clear();
    };
  }, []);

  // Re-render heatmap layer on entry / toggle change
  useEffect(() => {
    const group = heatLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (!showHeat) return;

    const heatPoints: [number, number, number][] = [];
    for (const e of entries) {
      if (e.lat !== null && e.lng !== null && e.withinJurisdiction) {
        const weight =
          e.triageTrack === "Police" || e.triageTrack === "PNP Endorsement" ? 1.0 : 0.72;
        heatPoints.push([e.lat, e.lng, weight]);
      }
    }

    if (heatPoints.length > 0 && typeof L.heatLayer === "function") {
      // Lower heat opacity when numbered markers are shown so rank numbers stay crisp
      const heat = L.heatLayer(heatPoints, {
        radius: 30,
        blur: 22,
        maxZoom: 17,
        minOpacity: showMarkers ? 0.2 : 0.34,
        gradient: {
          0.15: "#FEF08A",
          0.4: "#F59E0B",
          0.7: "#EA580C",
          1.0: "#B91C1C",
        },
      });
      group.addLayer(heat);
    }
  }, [entries, showHeat, showMarkers]);

  // Re-render numbered zone rank markers (1..N) synced with hovered / selected zone
  useEffect(() => {
    const group = markerLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    markersByZoneRef.current.clear();

    if (!showMarkers) return;

    const maxCount = Math.max(...zoneSummaries.map((z) => z.count), 1);

    zoneSummaries.forEach((z, idx) => {
      if (z.count === 0) return;

      const rank = idx + 1;
      const zoneDef = MALAMIG_ZONES.find((m) => m.name === z.zoneName);
      const baseSize = 26 + Math.round((z.count / maxCount) * 14); // 26px..40px
      const fill = getDensityColor(z.count, maxCount);
      const isActive = hoveredZone === z.zoneName || selectedZone === z.zoneName;
      const ringShadow = isActive
        ? "0 0 0 3px #17245D, 0 4px 12px rgba(23,36,93,0.38)"
        : "0 2px 6px rgba(15,23,42,0.28)";
      const scale = isActive ? "scale(1.16)" : "scale(1)";

      const icon = L.divIcon({
        className: "biis-zone-rank-marker",
        html: `<div style="width:${baseSize}px;height:${baseSize}px;border-radius:9999px;background:${fill};color:#FFFFFF;border:2px solid #FFFFFF;box-shadow:${ringShadow};transform:${scale};transition:transform 140ms ease,box-shadow 140ms ease;display:flex;align-items:center;justify-content:center;font-family:Inter,sans-serif;font-variant-numeric:tabular-nums;font-size:${baseSize >= 34 ? 13 : 12}px;font-weight:700;cursor:pointer;">${rank}</div>`,
        iconSize: [baseSize, baseSize],
        iconAnchor: [baseSize / 2, baseSize / 2],
      });

      const marker = L.marker([z.lat, z.lng], {
        icon,
        zIndexOffset: isActive ? 500 : 100 + Math.round((z.count / maxCount) * 50),
      });

      marker.bindTooltip(
        `<div style="font-family:Inter,sans-serif;min-width:175px;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.06em;color:#5B668F;font-weight:700;">Zone #${rank}</div>
          <div style="font-size:12px;font-weight:700;color:#17245D;margin-top:2px;">${escapeHtml(z.zoneName)}</div>
          <div style="font-size:12px;margin-top:4px;color:#17245D;">
            <strong style="font-variant-numeric:tabular-nums;">${z.count}</strong> ${z.count === 1 ? "incident" : "incidents"}
            <span style="color:#5B668F;"> · ${escapeHtml(z.peakWindow)}</span>
          </div>
          <div style="font-size:11px;color:#5B668F;margin-top:2px;">Top: ${escapeHtml(z.topNature)}</div>
        </div>`,
        { direction: "top", offset: [0, -(baseSize / 2 + 4)], className: "biis-map-tooltip" }
      );

      marker.bindPopup(
        `<div style="min-width:210px;font-family:Inter,sans-serif;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.08em;color:#5B668F;font-weight:700;">Zone #${rank} · Anonymized Area Count</div>
          <div style="font-size:13px;font-weight:700;color:#17245D;margin-top:2px;">${escapeHtml(z.zoneName)}</div>
          ${zoneDef?.description ? `<div style="font-size:11px;color:#5B668F;margin-top:2px;">${escapeHtml(zoneDef.description)}</div>` : ""}
          <div style="margin-top:8px;padding-top:6px;border-top:1px solid #D5D9EA;display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11px;">
            <div><span style="color:#5B668F;display:block;font-size:10px;">INCIDENTS</span><strong style="font-variant-numeric:tabular-nums;font-size:15px;color:#17245D;">${z.count}</strong></div>
            <div><span style="color:#5B668F;display:block;font-size:10px;">PEAK TIME</span><strong style="font-size:11px;color:#17245D;">${escapeHtml(z.peakWindow)}</strong></div>
          </div>
          <div style="margin-top:6px;font-size:11px;"><span style="color:#5B668F;">Top Nature: </span><strong>${escapeHtml(z.topNature)}</strong></div>
        </div>`
      );

      marker.on("mouseover", () => onHoverRef.current(z.zoneName));
      marker.on("mouseout", () => onHoverRef.current(null));
      marker.on("click", () => onSelectRef.current(z.zoneName));

      group.addLayer(marker);
      markersByZoneRef.current.set(z.zoneName, marker);
    });
  }, [zoneSummaries, showMarkers, hoveredZone, selectedZone]);

  // Smoothly pan & zoom when a zone row is clicked, or auto-fit active zones on filter change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (selectedZone) {
      const match = zoneSummaries.find((z) => z.zoneName === selectedZone);
      if (!match) return;
      map.flyTo([match.lat, match.lng], 17, { duration: 0.45 });
      const marker = markersByZoneRef.current.get(selectedZone);
      if (marker) {
        window.setTimeout(() => marker.openPopup(), 260);
      }
      return;
    }

    const active = zoneSummaries.filter((z) => z.count > 0);
    if (active.length === 1) {
      map.flyTo([active[0].lat, active[0].lng], 16, { duration: 0.4 });
    } else if (active.length > 1) {
      const bounds = L.latLngBounds(active.map((z) => [z.lat, z.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 16 });
    }
  }, [selectedZone, zoneSummaries]);

  const handleResetView = () => {
    onSelectZone(null);
    onHoverZone(null);
    mapRef.current?.flyTo(DEFAULT_CENTER, DEFAULT_ZOOM, { duration: 0.45 });
  };

  return (
    <div className="relative w-full h-full">
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label="Barangay Malamig Incident Hotspot Map"
      />

      {/* Reset View Button (Top-Right Overlay) */}
      <button
        type="button"
        onClick={handleResetView}
        title="Reset map to default Barangay Malamig center and zoom"
        className="absolute top-3 right-3 z-[400] h-8 px-2.5 rounded-md bg-white/95 hover:bg-brand-gray border border-brand-rule shadow-sm text-xs font-semibold text-brand-navy inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5 text-brand-muted" aria-hidden="true" />
        <span>Reset view</span>
      </button>

      {/* Desktop Compact Legend Overlay (Bottom-Left) */}
      <div className="hidden lg:block absolute bottom-4 left-3 z-[400] bg-white/95 backdrop-blur-xs border border-brand-rule rounded-lg shadow-sm px-3.5 py-2.5 w-48 pointer-events-none">
        <p className="text-[11px] font-semibold text-brand-navy mb-1.5">Incident density</p>
        <div
          className="h-2 w-full rounded-full"
          style={{ background: DENSITY_GRADIENT_CSS }}
        />
        <div className="flex items-center justify-between text-[10px] font-medium text-brand-muted mt-1">
          <span>Low</span>
          <span>Moderate</span>
          <span>High</span>
        </div>
      </div>
    </div>
  );
}
