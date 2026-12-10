import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { isPgError, type Role } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/auth/token";
import { getSessionFromCookieValue, type AppSession } from "@/lib/auth/session";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (m: string, details?: unknown) => new HttpError(400, m, "BAD_REQUEST", details);
export const forbidden = (m = "You do not have access to this resource.") => new HttpError(403, m, "FORBIDDEN");
export const notFound = (m = "Not found.") => new HttpError(404, m, "NOT_FOUND");
export const conflict = (m: string, details?: unknown) => new HttpError(409, m, "CONFLICT", details);

/** Same-origin check for state-changing requests (CSRF defence in depth on top of SameSite=Lax). */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Params = Record<string, string>;
export interface Ctx {
  req: NextRequest;
  session: AppSession;
  params: Params;
}

interface Options {
  roles: Role[];
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof HttpError) {
    return NextResponse.json({ error: e.message, code: e.code, details: e.details }, { status: e.status });
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      { error: e.issues[0]?.message ?? "Invalid input.", code: "VALIDATION", details: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
      { status: 400 },
    );
  }
  if (isPgError(e)) {
    if (e.code === "23505") return NextResponse.json({ error: "This record already exists.", code: "DUPLICATE" }, { status: 409 });
    if (e.code === "42501") return NextResponse.json({ error: "You do not have permission for this change.", code: "FORBIDDEN" }, { status: 403 });
    if (["23514", "22P02", "23502", "22007", "22008", "23503"].includes(e.code)) {
      return NextResponse.json({ error: "The submitted data is not valid.", code: "INVALID" }, { status: 400 });
    }
  }
  console.error("[api] unhandled error", e);
  return NextResponse.json({ error: "Something went wrong. Please try again.", code: "INTERNAL" }, { status: 500 });
}

/** Wrap a route handler with authentication, RBAC, CSRF and uniform error mapping. */
export function handler(
  opts: Options,
  fn: (ctx: Ctx) => Promise<Response | unknown>,
): (req: NextRequest, rc: { params: Promise<Params> }) => Promise<Response> {
  return async (req, rc) => {
    try {
      if (!["GET", "HEAD"].includes(req.method) && !sameOrigin(req)) {
        throw new HttpError(403, "Cross-site request blocked.", "CSRF");
      }
      const session = await getSessionFromCookieValue(req.cookies.get(SESSION_COOKIE)?.value);
      if (!session) throw new HttpError(401, "Please sign in again.", "UNAUTHENTICATED");
      if (!opts.roles.includes(session.role)) throw forbidden();
      const params = rc?.params ? await rc.params : {};
      const out = await fn({ req, session, params });
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readJson(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw badRequest("Request body must be valid JSON.");
  }
}

export function clientIp(req: NextRequest): string {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}
