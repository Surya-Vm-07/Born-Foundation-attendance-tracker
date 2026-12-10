import { handler, readJson } from "@/lib/api";
import { withRls } from "@/lib/db";
import { editAttendanceSchema, uuid } from "@/lib/validation";
import { editAttendance, getSessionDetail } from "@/lib/attendance/service";
import { afterAttendanceChange } from "@/lib/alerts";

export const GET = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ session, params }) => {
  const id = uuid.parse(params.id);
  return withRls(session.actor, (db) => getSessionDetail(db, session, id));
});

/** Correction inside the edit window (admin: any time). Audited with before/after per student. */
export const PATCH = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ req, session, params }) => {
  const id = uuid.parse(params.id);
  const body = editAttendanceSchema.parse(await readJson(req));
  const r = await withRls(session.actor, (db) => editAttendance(db, session, id, body.absentStudentIds, body.reason));
  if (r.changed > 0) afterAttendanceChange(r.studentIds);
  return { ok: true, changed: r.changed };
});
