import { config } from "dotenv";
config({ path: ".env.local" });
config({ path: ".env" });

import { eq } from "drizzle-orm";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";
import { normalizeLegacyCaseStatus } from "../lib/types";

/**
 * One-time idempotent migration from the legacy 8 case statuses to the 7 paper statuses:
 *   Active -> Pending
 *   Under Mediation -> Referred (referredTo: "Lupon")
 *   Endorsed to PNP -> Referred (referredTo: "Police")
 *   Referred External -> Referred (referredTo: existing referral office)
 *   Settled, CFA Issued, Closed -> Resolved (adds "CFA issued" remark for CFA Issued rows)
 *   Voided -> Voided
 *
 * Usage: npx tsx src/db/migrate-statuses.ts
 */
async function main() {
  const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error("Missing DATABASE_URL or DATABASE_URL_UNPOOLED in environment.");
  }

  const sql = neon(dbUrl);
  const db = drizzle(sql, { schema });

  const entries = await db.select().from(schema.blotterEntries);
  let migratedCount = 0;
  let cfaRemarkCount = 0;
  const nowIso = new Date().toISOString();

  for (const row of entries) {
    const rawStatus = row.status as string;
    const normalized = normalizeLegacyCaseStatus(rawStatus, row.triageTrack, row.referredTo);
    const nextReferredTo =
      normalized.referredTo ??
      row.referredTo ??
      (row.triageTrack === "PNP Endorsement" ? "Police" : row.triageTrack);

    const statusChanged = rawStatus !== normalized.status;
    const referredChanged = (row.referredTo ?? null) !== (nextReferredTo ?? null);

    if (statusChanged || referredChanged) {
      await db
        .update(schema.blotterEntries)
        .set({
          status: normalized.status,
          referredTo: nextReferredTo ?? null,
        })
        .where(eq(schema.blotterEntries.id, row.id));
      migratedCount += 1;
    }

    if (rawStatus === "CFA Issued") {
      const remarkId = `${row.entryNo}-migrated-cfa`;
      await db
        .insert(schema.caseUpdates)
        .values({
          id: remarkId,
          entryId: row.id,
          timestamp: nowIso,
          author: "System Migration",
          authorRole: "captain",
          updateType: "status_change",
          notes: 'CFA issued (migrated from legacy status "CFA Issued").',
        })
        .onConflictDoNothing();
      cfaRemarkCount += 1;
    }
  }

  console.log(
    `Case status migration complete. Checked ${entries.length} records, updated ${migratedCount} records, added ${cfaRemarkCount} CFA remarks.`
  );
}

main().catch((err) => {
  console.error("Status migration failed:", err);
  process.exit(1);
});
