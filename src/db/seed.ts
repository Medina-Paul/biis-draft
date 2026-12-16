import { config } from "dotenv";
config({ path: ".env.local" });
config({ path: ".env" });

import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";
import { loadSeedBlotterEntries } from "../lib/seed-loader";
import type { UserRole } from "../lib/types";

const SEED_STAFF: Array<{
  email: string;
  password: string;
  fullName: string;
  role: UserRole;
}> = [
  {
    email: "captain@malamig.gov.ph",
    password: process.env.SEED_STAFF_PASSWORD || "Malamig2026!",
    fullName: "PB Cynthia M. Caluya",
    role: "captain",
  },
  {
    email: "desk@malamig.gov.ph",
    password: process.env.SEED_STAFF_PASSWORD || "Malamig2026!",
    fullName: "Desk Officer M. Reyes",
    role: "desk_officer",
  },
  {
    email: "lupon@malamig.gov.ph",
    password: process.env.SEED_STAFF_PASSWORD || "Malamig2026!",
    fullName: "Lupon Sec. R. Soriano",
    role: "lupon",
  },
  {
    email: "bantay@malamig.gov.ph",
    password: process.env.SEED_STAFF_PASSWORD || "Malamig2026!",
    fullName: "Bantay Chief D. Mendoza",
    role: "bantay_bayan",
  },
];

async function ensureNeonAuthUser(
  sql: NeonQueryFunction<false, false>,
  authBaseUrl: string,
  staff: { email: string; password: string; fullName: string }
): Promise<string> {
  // Check if user already exists in neon_auth.user
  const existing = (await sql`
    SELECT id FROM neon_auth."user" WHERE lower(email) = lower(${staff.email}) LIMIT 1
  `) as Array<{ id: string }>;

  if (existing.length > 0 && existing[0]?.id) {
    return existing[0].id;
  }

  // Create via Neon Auth email sign-up endpoint
  const res = await fetch(`${authBaseUrl.replace(/\/$/, "")}/sign-up/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
    },
    body: JSON.stringify({
      email: staff.email,
      password: staff.password,
      name: staff.fullName,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to create Neon Auth user ${staff.email}: ${res.status} ${errText}`);
  }

  const data = (await res.json()) as { user?: { id: string } };
  if (!data.user?.id) {
    throw new Error(`Neon Auth sign-up did not return a user ID for ${staff.email}`);
  }
  return data.user.id;
}

async function main() {
  const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  const authBaseUrl = process.env.NEON_AUTH_BASE_URL;

  if (!dbUrl) throw new Error("Missing DATABASE_URL / DATABASE_URL_UNPOOLED");
  if (!authBaseUrl) throw new Error("Missing NEON_AUTH_BASE_URL");

  const sql = neon(dbUrl);
  const db = drizzle(sql, { schema });

  console.log("1. Seeding staff accounts in Neon Auth + staff_profiles...");
  for (const staff of SEED_STAFF) {
    const userId = await ensureNeonAuthUser(sql, authBaseUrl, staff);
    await db
      .insert(schema.staffProfiles)
      .values({
        userId,
        email: staff.email.toLowerCase(),
        fullName: staff.fullName,
        role: staff.role,
        isActive: true,
        createdBy: "system_seed",
      })
      .onConflictDoUpdate({
        target: schema.staffProfiles.userId,
        set: {
          fullName: staff.fullName,
          role: staff.role,
          isActive: true,
          updatedAt: new Date(),
        },
      });
    console.log(`   - ${staff.role.padEnd(13)} | ${staff.email} (${staff.fullName})`);
  }

  console.log("2. Seeding default system_settings...");
  await db
    .insert(schema.systemSettings)
    .values({
      id: "default",
      heatmapEnabled: true,
      ocrEnabled: true,
      readiness: {
        pbApproval: false,
        privacyImpactAssessment: false,
        dpoDesignated: false,
      },
      threshold: { count: 3, days: 30 },
      lastBackupAt: "2026-12-12T02:00:00+08:00",
    })
    .onConflictDoNothing();

  console.log("3. Seeding blotter entries & case updates...");
  const entries = loadSeedBlotterEntries();
  let insertedEntries = 0;

  for (const entry of entries) {
    await db
      .insert(schema.blotterEntries)
      .values({
        id: entry.id,
        entryNo: entry.entryNo,
        logbookRef: entry.logbookRef,
        dateFiled: entry.dateFiled,
        complainantName: entry.complainantName,
        age: entry.age,
        sex: entry.sex,
        civilStatus: entry.civilStatus,
        complainantAddress: entry.complainantAddress,
        complainantContact: entry.complainantContact,
        respondentName: entry.respondentName,
        isUnidentified: entry.isUnidentified,
        respondentAddress: entry.respondentAddress,
        respondentContact: entry.respondentContact,
        respondentIsResident: entry.respondentIsResident,
        incidentDate: entry.incidentDate,
        incidentTime: entry.incidentTime,
        placeOfIncident: entry.placeOfIncident,
        locationZone: entry.locationZone,
        lat: entry.lat,
        lng: entry.lng,
        natureOfComplaint: entry.natureOfComplaint,
        statementOfComplaint: entry.statementOfComplaint,
        withinJurisdiction: entry.withinJurisdiction,
        triageTrack: entry.triageTrack,
        status: entry.status,
        referredTo: entry.referredTo ?? null,
        sourceMode: entry.sourceMode,
        scanImageDataUrl: entry.scanImageDataUrl ?? null,
        verificationStatus: entry.verificationStatus,
        verifiedBy: entry.verifiedBy ?? null,
        verifiedAt: entry.verifiedAt ?? null,
        complainantAddressParts: entry.complainantAddressParts ?? null,
        respondentAddressParts: entry.respondentAddressParts ?? null,
        placeOfIncidentParts: entry.placeOfIncidentParts ?? null,
        addressNeedsReview: entry.addressNeedsReview ?? null,
        isLocked: entry.isLocked,
        lockedAt: entry.lockedAt ?? null,
        encodedBy: entry.encodedBy,
      })
      .onConflictDoNothing();

    for (const u of entry.updates) {
      await db
        .insert(schema.caseUpdates)
        .values({
          id: u.id,
          entryId: entry.id,
          timestamp: u.timestamp,
          author: u.author,
          authorRole: u.authorRole,
          updateType: u.updateType,
          notes: u.notes,
        })
        .onConflictDoNothing();
    }
    insertedEntries++;
  }
  console.log(`   - Processed ${insertedEntries} blotter entries.`);

  console.log("4. Seeding initial audit logs...");
  const sample = entries.slice(0, 6);
  const initialAudits = [
    {
      id: "aud-init-1",
      timestamp: "2026-12-06T08:00:00+08:00",
      actor: "PB Cynthia M. Caluya",
      role: "captain" as UserRole,
      action: "TOGGLE_SETTING" as const,
      entityId: "system_settings",
      details: "Enabled Barangay Malamig Hotspot Map and Optional Assisted OCR preview modules.",
    },
    ...sample.map((entry, idx) => ({
      id: `aud-seed-${idx + 2}`,
      timestamp: `${entry.dateFiled}T10:${String(10 + idx * 7).padStart(2, "0")}:00+08:00`,
      actor: entry.encodedBy,
      role: "desk_officer" as UserRole,
      action: (idx === 1 ? "PRINT_EXTRACT" : "CREATE_ENTRY") as "PRINT_EXTRACT" | "CREATE_ENTRY",
      entityId: entry.entryNo,
      details:
        idx === 1
          ? `Printed official blotter extract (${entry.logbookRef}) for ${entry.triageTrack}.`
          : `Encoded blotter ${entry.entryNo} (${entry.logbookRef}) — ${entry.natureOfComplaint}.`,
    })),
  ];

  for (const log of initialAudits) {
    await db.insert(schema.auditLogs).values(log).onConflictDoNothing();
  }

  console.log("Seed complete!");
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
