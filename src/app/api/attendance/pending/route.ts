import { handler } from "@/lib/api";
import { withRls } from "@/lib/db";
import { lookbackDays, pendingAttendance } from "@/lib/data/faculty";

export const GET = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ req, session }) => {
  const all = session.role === "ADMIN" && req.nextUrl.searchParams.get("scope") === "all";
  const items = await withRls(session.actor, async (db) => pendingAttendance(db, all ? null : session.userId, await lookbackDays(db)));
  return { items };
});
