import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { handler, readJson, HttpError } from "@/lib/api";
import { withAnon, withRls } from "@/lib/db";
import { changePasswordSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { signSession, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/auth/token";

/** Self-service password change. Revokes all other sessions and re-issues this one. */
export const POST = handler({ roles: ["ADMIN", "FACULTY", "STUDENT", "PARENT"] }, async ({ req, session }) => {
  const { current, next } = changePasswordSchema.parse(await readJson(req));
  const me = await withAnon((db) => db.maybe<{ password_hash: string }>("SELECT password_hash FROM auth_lookup($1)", [session.registerNumber]));
  if (!me || !(await bcrypt.compare(current, me.password_hash))) throw new HttpError(400, "Current password is incorrect.", "BAD_PASSWORD");
  if (current === next) throw new HttpError(400, "New password must be different.", "SAME_PASSWORD");
  const hash = await bcrypt.hash(next, 12);
  const version = await withRls(session.actor, async (db) => {
    const r = await db.one<{ v: Date }>("SELECT change_own_password($1) AS v", [hash]);
    await audit(db, session.userId, "AUTH_PASSWORD_CHANGE", "user", session.userId);
    return r.v;
  });
  // Every other session carries the old version and is now rejected; this one is re-issued with the new version.
  const token = await signSession({ sub: session.userId, role: session.role, name: session.name, reg: session.registerNumber, pwv: version.getTime() });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
});
