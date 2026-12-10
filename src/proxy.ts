import { NextResponse, type NextRequest } from "next/server";
import { AREA_ROLES, ROLE_HOME, SESSION_COOKIE, verifySession } from "@/lib/auth/token";

/**
 * Edge of the RBAC model (layer 1 of 3):
 *   1. this proxy: no valid session → /login; wrong role for an area → own home
 *   2. every page/route handler re-checks role + active user against the DB
 *   3. Postgres RLS filters every row by the caller's identity
 */
const PUBLIC_API = ["/api/auth/login", "/api/auth/logout", "/api/cron/"];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const claims = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname.startsWith("/api/")) {
    if (PUBLIC_API.some((p) => pathname.startsWith(p))) return NextResponse.next();
    if (!claims) return NextResponse.json({ error: "Please sign in again.", code: "UNAUTHENTICATED" }, { status: 401 });
    return NextResponse.next();
  }

  if (pathname === "/login") {
    return claims ? NextResponse.redirect(new URL(ROLE_HOME[claims.role], req.url)) : NextResponse.next();
  }

  if (pathname === "/") {
    return NextResponse.redirect(new URL(claims ? ROLE_HOME[claims.role] : "/login", req.url));
  }

  const area = Object.keys(AREA_ROLES).find((a) => pathname === a || pathname.startsWith(`${a}/`));
  if (area) {
    if (!claims) {
      const url = new URL("/login", req.url);
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
    if (!AREA_ROLES[area].includes(claims.role)) {
      return NextResponse.redirect(new URL(ROLE_HOME[claims.role], req.url));
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icons/|sw.js|manifest.webmanifest|favicon.ico|offline).*)"],
};
