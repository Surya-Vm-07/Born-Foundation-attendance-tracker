import { NextResponse, type NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { withAnon, withRls, type Role } from "@/lib/db";
import { loginSchema } from "@/lib/validation";
import { clientIp, errorResponse, HttpError } from "@/lib/api";
import { signSession, SESSION_COOKIE, SESSION_TTL_SECONDS, ROLE_HOME } from "@/lib/auth/token";
import { audit } from "@/lib/audit";

const WINDOW_MIN = 15;
const MAX_PER_ID = 5;
const MAX_PER_IP = 30;
// Constant-time-ish failure path when the user does not exist.
const DUMMY_HASH = "$2b$12$BxhezoajTfpM7QqLYF76wuBO0fc3MHQtP4pv6NO13GiR8bnggMzUS";

export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (!origin || !host || new URL(origin).host !== host) throw new HttpError(403, "Cross-site request blocked.", "CSRF");

    const { identifier, password } = loginSchema.parse(await req.json().catch(() => ({})));
    const ip = clientIp(req);

    const user = await withAnon(async (db) => {
      const f = await db.one<{ by_identifier: number; by_ip: number }>("SELECT * FROM auth_recent_failures($1, $2, $3)", [identifier, ip, WINDOW_MIN]);
      if (f.by_identifier >= MAX_PER_ID || f.by_ip >= MAX_PER_IP) {
        throw new HttpError(429, `Too many failed attempts. Try again in ${WINDOW_MIN} minutes or contact the coordinator.`, "RATE_LIMITED");
      }
      return db.maybe<{ id: string; role: Role; full_name: string; register_number: string; password_hash: string; is_active: boolean; password_changed_at: Date }>(
        "SELECT * FROM auth_lookup($1)",
        [identifier],
      );
    });

    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    await withAnon((db) => db.exec("SELECT auth_record_attempt($1, $2, $3)", [identifier, ip, !!(ok && user?.is_active)]));
    if (!user || !ok || !user.is_active) {
      throw new HttpError(401, "Incorrect register number/email or password.", "INVALID_CREDENTIALS");
    }

    const token = await signSession({ sub: user.id, role: user.role, name: user.full_name, reg: user.register_number, pwv: user.password_changed_at.getTime() });
    await withRls({ userId: user.id, role: user.role }, (db) => audit(db, user.id, "AUTH_LOGIN", "user", user.id, { ip }));

    const next = req.nextUrl.searchParams.get("next");
    const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
    const res = NextResponse.json({ ok: true, redirectTo: safeNext ?? ROLE_HOME[user.role], role: user.role });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
