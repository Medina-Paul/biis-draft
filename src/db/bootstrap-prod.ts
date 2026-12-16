import { config } from "dotenv";
config({ path: ".env.local" });
config({ path: ".env" });

import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

async function main() {
  const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  const authBaseUrl = process.env.NEON_AUTH_BASE_URL;
  const email = (process.env.CAPTAIN_EMAIL || "captain@malamig.gov.ph").trim().toLowerCase();
  const password = process.env.CAPTAIN_PASSWORD;
  const fullName = process.env.CAPTAIN_NAME || "PB Cynthia M. Caluya";

  if (!dbUrl) throw new Error("Missing DATABASE_URL / DATABASE_URL_UNPOOLED");
  if (!authBaseUrl) throw new Error("Missing NEON_AUTH_BASE_URL");
  if (!password || password.length < 10) {
    throw new Error("Set CAPTAIN_PASSWORD (10+ characters) before running production bootstrap.");
  }

  const sql = neon(dbUrl);
  const db = drizzle(sql, { schema });

  const existing = (await sql`
    SELECT id FROM neon_auth."user" WHERE lower(email) = lower(${email}) LIMIT 1
  `) as Array<{ id: string }>;

  let userId: string;
  if (existing[0]?.id) {
    userId = existing[0].id;
  } else {
    const res = await fetch(`${authBaseUrl.replace(/\/$/, "")}/sign-up/email`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: process.env.PRODUCTION_ORIGIN || "http://localhost:3000",
      },
      body: JSON.stringify({ email, password, name: fullName }),
    });
    if (!res.ok) {
      throw new Error(`Neon Auth sign-up failed: ${res.status} ${await res.text()}`);
    }
    const created = (await res.json()) as { user?: { id: string } };
    if (!created.user?.id) throw new Error("Missing user ID from Neon Auth");
    userId = created.user.id;
  }

  await db
    .insert(schema.staffProfiles)
    .values({
      userId,
      email,
      fullName,
      role: "captain",
      isActive: true,
      createdBy: "production_bootstrap",
    })
    .onConflictDoNothing();

  await db
    .insert(schema.systemSettings)
    .values({
      id: "default",
      heatmapEnabled: false,
      ocrEnabled: true,
      readiness: {
        pbApproval: false,
        privacyImpactAssessment: false,
        dpoDesignated: false,
      },
      threshold: { count: 3, days: 30 },
      lastBackupAt: new Date().toISOString(),
    })
    .onConflictDoNothing();

  console.log(`Production bootstrap complete. Captain account ready: ${email} (${fullName}).`);
}

main().catch((err) => {
  console.error("Bootstrap failed:", err);
  process.exit(1);
});
