import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withRls, type Actor, type Role } from "@/lib/db";
import { SESSION_COOKIE, verifySession, ROLE_HOME } from "./token";

export interface AppSession {
  userId: string;
  role: Role;
  name: string;
  registerNumber: string;
  department: string | null;
  canSubstitute: boolean;
  actor: Actor;
}

/**
 * Verify the JWT AND re-check the user row on every request, so deactivation,
 * a role change or a password change/reset takes effect immediately (not at token expiry).
 */
async function loadFromToken(token: string | undefined): Promise<AppSession | null> {
  const claims = await verifySession(token);
  if (!claims) return null;
  const actor: Actor = { userId: claims.sub, role: claims.role };
  const row = await withRls(actor, (db) =>
    db.maybe<{ role: Role; is_active: boolean; full_name: string; register_number: string; department: string | null; can_substitute: boolean; password_changed_at: Date }>(
      "SELECT role, is_active, full_name, register_number, department, can_substitute, password_changed_at FROM users WHERE id = app_uid()",
    ),
  );
  if (!row || !row.is_active || row.role !== claims.role) return null;
  // A password change/reset bumps the version, revoking every session signed with the old one.
  if (claims.pwv !== row.password_changed_at.getTime()) return null;
  return {
    userId: claims.sub,
    role: row.role,
    name: row.full_name,
    registerNumber: row.register_number,
    department: row.department,
    canSubstitute: row.can_substitute,
    actor,
  };
}

export const getSession = cache(async (): Promise<AppSession | null> => {
  const jar = await cookies();
  return loadFromToken(jar.get(SESSION_COOKIE)?.value);
});

export async function getSessionFromCookieValue(token: string | undefined) {
  return loadFromToken(token);
}

/** For server components: redirect away unless the user has one of `roles`. */
export async function requireRole(...roles: Role[]): Promise<AppSession> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!roles.includes(s.role)) redirect(ROLE_HOME[s.role]);
  return s;
}
