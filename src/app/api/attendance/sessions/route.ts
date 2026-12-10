import { handler, readJson } from "@/lib/api";
import { withRls } from "@/lib/db";
import { submitAttendanceSchema } from "@/lib/validation";
import { submitAttendance } from "@/lib/attendance/service";
import { afterAttendanceChange } from "@/lib/alerts";

/** Submit attendance (Automatic / Manual / Substitute). One transaction; duplicate periods → 409. */
export const POST = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ req, session }) => {
  const input = submitAttendanceSchema.parse(await readJson(req));
  const result = await withRls(session.actor, (db) => submitAttendance(db, session, input));
  if (!result.replayed) afterAttendanceChange(result.studentIds);
  return { ok: true, sessionIds: result.sessionIds, replayed: result.replayed, rosterSize: result.rosterSize, absentCount: result.absentCount };
});
