/** JWT helpers usable from both the proxy and route handlers (no DB access here). */
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@/lib/db";

export const SESSION_COOKIE = "bf_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 10; // 10 h — one working day

export interface SessionClaims {
  sub: string;
  role: Role;
  name: string;
  reg: string;
  /** password version = users.password_changed_at in ms; a mismatch means the session was revoked */
  pwv: number;
}

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(s);
}

export async function signSession(c: SessionClaims): Promise<string> {
  return new SignJWT({ role: c.role, name: c.name, reg: c.reg, pwv: c.pwv })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(c.sub)
    .setIssuedAt()
    .setIssuer("born-attendance")
    .setAudience("born-attendance")
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secret());
}

const ROLES = new Set<Role>(["ADMIN", "FACULTY", "STUDENT", "PARENT"]);

export async function verifySession(token: string | undefined): Promise<SessionClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), {
      algorithms: ["HS256"],
      issuer: "born-attendance",
      audience: "born-attendance",
    });
    const role = payload.role as Role;
    if (!payload.sub || !ROLES.has(role) || typeof payload.pwv !== "number") return null;
    return { sub: payload.sub, role, name: String(payload.name ?? ""), reg: String(payload.reg ?? ""), pwv: payload.pwv };
  } catch {
    return null;
  }
}

export const ROLE_HOME: Record<Role, string> = {
  ADMIN: "/admin",
  FACULTY: "/faculty",
  STUDENT: "/student",
  PARENT: "/parent",
};

/** Which roles may open which top-level area (admin can also take attendance). */
export const AREA_ROLES: Record<string, Role[]> = {
  "/admin": ["ADMIN"],
  "/faculty": ["FACULTY", "ADMIN"],
  "/student": ["STUDENT"],
  "/parent": ["PARENT"],
  "/account": ["ADMIN", "FACULTY", "STUDENT", "PARENT"],
};
