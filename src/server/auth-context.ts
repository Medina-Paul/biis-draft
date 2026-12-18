import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { auth } from "@/lib/auth/server";
import type { AuditLogEntry, StaffProfile, UserRole } from "@/lib/types";
import { can, type Capability } from "@/lib/permissions";

export type AuthResolution =
  | { ok: true; profile: StaffProfile }
  | { ok: false; status: 401 | 403; code: "UNAUTHENTICATED" | "NO_PROFILE" | "INACTIVE"; message: string };

export function serializeStaffProfile(
  row: typeof schema.staffProfiles.$inferSelect
): StaffProfile {
  return {
    userId: row.userId,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    isActive: row.isActive,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function resolveAuthContext(): Promise<AuthResolution> {
  const { data: session } = await auth.getSession();
  if (!session?.user?.id) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHENTICATED",
      message: "Authentication required.",
    };
  }

  const rows = await db
    .select()
    .from(schema.staffProfiles)
    .where(eq(schema.staffProfiles.userId, session.user.id))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return {
      ok: false,
      status: 403,
      code: "NO_PROFILE",
      message: "Your account is not provisioned in the Barangay Blotter Management System. Contact the Barangay Captain.",
    };
  }

  if (!row.isActive) {
    return {
      ok: false,
      status: 403,
      code: "INACTIVE",
      message: "Your Barangay Blotter Management System staff account has been deactivated. Contact the Barangay Captain.",
    };
  }

  return { ok: true, profile: serializeStaffProfile(row) };
}

export async function writeAuditLog(params: {
  actor: string;
  actorId?: string | null;
  role: UserRole;
  action: AuditLogEntry["action"];
  entityId: string;
  details: string;
}): Promise<AuditLogEntry> {
  const item: AuditLogEntry = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    actor: params.actor,
    role: params.role,
    action: params.action,
    entityId: params.entityId,
    details: params.details,
  };

  await db.insert(schema.auditLogs).values({
    ...item,
    actorId: params.actorId ?? null,
  });

  return item;
}

export async function requireCapability(
  capability: Capability,
  attemptedResource: string
): Promise<
  | { ok: true; profile: StaffProfile }
  | { ok: false; status: 401 | 403; error: string }
> {
  const resolved = await resolveAuthContext();
  if (!resolved.ok) {
    return { ok: false, status: resolved.status, error: resolved.message };
  }

  if (!can(resolved.profile.role, capability)) {
    await writeAuditLog({
      actor: resolved.profile.fullName,
      actorId: resolved.profile.userId,
      role: resolved.profile.role,
      action: "ACCESS_DENIED",
      entityId: attemptedResource,
      details: `Server-side RBAC blocked ${resolved.profile.fullName} (${resolved.profile.role}) from ${attemptedResource} (missing capability: ${capability}).`,
    });
    return {
      ok: false,
      status: 403,
      error: `Access restricted: your role (${resolved.profile.role}) does not have '${capability}' permission.`,
    };
  }

  return { ok: true, profile: resolved.profile };
}
