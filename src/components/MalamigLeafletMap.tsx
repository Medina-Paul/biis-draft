"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet.heat";
import { BARANGAY_INFO, MALAMIG_ZONES } from "@/lib/malamig-zones";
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

interface Props {
  entries: HeatPoint[];
  zoneSummaries: ZoneSummaryRow[];
  showHeat: boolean;
  showMarkers: boolean;
}

export default function MalamigLeafletMap({
  entries,
  zoneSummaries,
  showHeat,
  showMarkers,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [BARANGAY_INFO.hallCoords.lat, BARANGAY_INFO.hallCoords.lng],
      zoom: 16,
      minZoom: 14,
      maxZoom: 19,
      zoomControl: true,
    });

    // Free OpenStreetMap tiles (styled subtly via .leaflet-tile-pane in globals.css for crisp Swiss aesthetic)
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    // Barangay Malamig Hall Marker
    const hallMarker = L.circleMarker(
      [BARANGAY_INFO.hallCoords.lat, BARANGAY_INFO.hallCoords.lng],
      {
        radius: 7,
        fillColor: "#17245D",
        color: "#FFFFFF",
        weight: 2,
        fillOpacity: 1,
      }
    ).addTo(map);

    hallMarker.bindTooltip(
      `<div style="font-family: Inter, sans-serif; font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 700; color: #17245D;">BARANGAY MALAMIG HALL<br/><span style="font-weight: 400; color: #5B668F;">555 Cresta Circle, Makiling St.</span></div>`,
      { direction: "top", offset: [0, -8] }
    );

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Re-render heatmap & area count overlays on filter change
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (showHeat) {
      const heatPoints: [number, number, number][] = [];
      for (const e of entries) {
        if (e.lat !== null && e.lng !== null && e.withinJurisdiction) {
          const weight = e.triageTrack === "PNP Endorsement" ? 1.0 : 0.72;
          heatPoints.push([e.lat, e.lng, weight]);
        }
      }

      if (heatPoints.length > 0 && typeof L.heatLayer === "function") {
        const heat = L.heatLayer(heatPoints, {
          radius: 34,
          blur: 24,
          maxZoom: 17,
          minOpacity: 0.35,
          gradient: {
            0.2: "#F5C242",
            0.45: "#2637B8",
            0.7: "#D97706",
            1.0: "#C24470",
          },
        });
        group.addLayer(heat);
      }
    }

    if (showMarkers) {
      const maxCount = Math.max(...zoneSummaries.map((z) => z.count), 1);

      for (const z of zoneSummaries) {
        if (z.count === 0) continue;
        const zoneDef = MALAMIG_ZONES.find((m) => m.name === z.zoneName);
        const radius = 12 + Math.round((z.count / maxCount) * 16);
        const isHigh = z.count >= Math.max(6, Math.ceil(maxCount * 0.65));

        const circle = L.circleMarker([z.lat, z.lng], {
          radius,
          fillColor: isHigh ? "#C24470" : "#2637B8",
          color: "#17245D",
          weight: 2,
          fillOpacity: 0.75,
        });

        circle.bindPopup(
          `<div style="min-width: 210px; font-family: Inter, sans-serif;">
            <div style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #2637B8; font-weight: 700;">Area Incident Count (Anonymized)</div>
            <div style="font-size: 13px; font-weight: 700; color: #17245D; margin-top: 2px;">${z.zoneName}</div>
            <div style="font-size: 11px; color: #5B668F; margin-top: 2px;">${zoneDef?.description ?? ""}</div>
            <div style="margin-top: 8px; padding-top: 6px; border-top: 1px solid #D5D9EA; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; font-size: 11px;">
              <div><span style="color: #5B668F; display: block; font-size: 10px;">TOTAL BLOTTERS</span><strong style="font-variant-numeric: tabular-nums; font-size: 15px; color: #17245D;">${z.count}</strong></div>
              <div><span style="color: #5B668F; display: block; font-size: 10px;">PEAK PERIOD</span><strong style="font-size: 11px; color: #17245D;">${z.peakWindow}</strong></div>
            </div>
            <div style="margin-top: 6px; font-size: 11px;"><span style="color: #5B668F;">Top Nature: </span><strong>${z.topNature}</strong></div>
          </div>`
        );

        // Numeric badge centered over the zone
        const label = L.divIcon({
          className: "biis-zone-count-label",
          html: `<div style="width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; font-family: Inter, sans-serif; font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 700; color: #FFFFFF; pointer-events: none;">${z.count}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });

        group.addLayer(circle);
        group.addLayer(L.marker([z.lat, z.lng], { icon: label, interactive: false }));
      }
    }
  }, [entries, zoneSummaries, showHeat, showMarkers]);

  return (
    <div
      ref={containerRef}
      className="w-full h-[500px] border border-brand-rule"
      aria-label="Barangay Malamig Incident Hotspot Map"
    />
  );
}
