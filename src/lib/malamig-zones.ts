export interface LocationZoneInfo {
  id: string;
  name: string;
  type: "corridor" | "street" | "circle" | "hall" | "outside";
  lat: number | null;
  lng: number | null;
  description: string;
}

export const BARANGAY_INFO = {
  name: "Barangay Malamig",
  city: "City of Mandaluyong",
  systemShort: "BIIS",
  systemFull: "Barangay Incident Intelligence System",
  address: "555 Cresta Circle, Makiling Street, Barangay Malamig, City of Mandaluyong",
  phones: ["8477-7955", "8533-1319"],
  pnpHotline: "8532-2145",
  cityHallHotline: "(02) 8532-5001",
  punongBarangay: "Cynthia M. Caluya",
  landArea: "29.52 has.",
  population: "5,853",
  hallCoords: {
    lat: 14.5748861,
    lng: 121.0442602,
  },
};

export const MALAMIG_ZONES: LocationZoneInfo[] = [
  {
    id: "boni-corridor",
    name: "Boni Avenue (Light Residences / Condo Corridor)",
    type: "corridor",
    lat: 14.5736,
    lng: 121.0481,
    description: "High-density residential condo towers, Light Mall, and MRT Boni frontage",
  },
  {
    id: "dansalan",
    name: "Dansalan Street",
    type: "street",
    lat: 14.5761,
    lng: 121.0462,
    description: "Interior residential street and neighborhood commercial alleys",
  },
  {
    id: "maysilo-sf",
    name: "Maysilo Circle / San Francisco St",
    type: "circle",
    lat: 14.5768,
    lng: 121.0419,
    description: "San Francisco St. residential stretch bordering Maysilo Circle",
  },
  {
    id: "pioneer-reliance",
    name: "Pioneer Street / Reliance",
    type: "corridor",
    lat: 14.5724,
    lng: 121.0504,
    description: "Commercial strip, Flair Towers vicinity, and loading zones",
  },
  {
    id: "ligaya",
    name: "Ligaya Street",
    type: "street",
    lat: 14.5754,
    lng: 121.0448,
    description: "Residential street near Cresta Circle and Barangay Hall",
  },
  {
    id: "barangka-border",
    name: "Barangka Drive Border",
    type: "street",
    lat: 14.5731,
    lng: 121.0434,
    description: "Western boundary road along Barangka Drive commercial strip",
  },
  {
    id: "cresta-makiling",
    name: "Cresta Circle / Makiling Street (Barangay Hall)",
    type: "hall",
    lat: 14.5749,
    lng: 121.0443,
    description: "Barangay Malamig Hall perimeter and Cresta Circle",
  },
  {
    id: "outside",
    name: "Outside Barangay Malamig",
    type: "outside",
    lat: null,
    lng: null,
    description: "Non-resident respondent or external jurisdiction referral",
  },
];

export const COMPLAINT_CATEGORIES = [
  "Noise/Disturbance",
  "Rental/Condo Dispute",
  "Verbal Altercation",
  "Physical Injury",
  "Theft",
  "Threats",
  "Estafa / Unpaid Debt",
  "Property Damage",
  "Parking Dispute",
  "Traffic / Minor Collision",
  "Harassment",
  "Other",
] as const;

export const ADJACENT_BARANGAYS = [
  "Barangay Highway Hills",
  "Barangay Plainview",
  "Barangay Barangka Ilaya",
  "Barangay Barangka Itaas",
  "Barangay Barangka Drive",
  "Barangay San Jose",
  "PNP Mandaluyong Station",
] as const;

export function getZoneCoords(zoneName: string, jitterSeed?: string): { lat: number | null; lng: number | null } {
  const match = MALAMIG_ZONES.find(
    (z) => z.name.toLowerCase() === zoneName.trim().toLowerCase()
  );
  if (!match || match.lat === null || match.lng === null) {
    return { lat: null, lng: null };
  }
  if (!jitterSeed) {
    return { lat: match.lat, lng: match.lng };
  }
  // Deterministic small offset (~60-110m) so markers/heat points don't stack on one pixel
  let hash = 0;
  for (let i = 0; i < jitterSeed.length; i++) {
    hash = (hash * 31 + jitterSeed.charCodeAt(i)) % 10000;
  }
  const latOffset = (((hash % 100) / 100) - 0.5) * 0.0014;
  const lngOffset = ((((Math.floor(hash / 100)) % 100) / 100) - 0.5) * 0.0014;
  return {
    lat: Number((match.lat + latOffset).toFixed(6)),
    lng: Number((match.lng + lngOffset).toFixed(6)),
  };
}
