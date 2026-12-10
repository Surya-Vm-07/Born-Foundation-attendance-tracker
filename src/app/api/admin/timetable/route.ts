import { handler, readJson, badRequest, notFound } from "@/lib/api";
import { withRls } from "@/lib/db";
import { slotSchema, uuid } from "@/lib/validation";
import { audit } from "@/lib/audit";

/** Upsert a Monday–Saturday timetable slot (batch, day, period are the natural key). */
export const PUT = handler({ roles: ["ADMIN"] }, async ({ req, session }) => {
  const s = slotSchema.parse(await readJson(req));
  return withRls(session.actor, async (db) => {
    const subj = await db.maybe("SELECT 1 FROM subjects WHERE id = $1 AND batch_id = $2", [s.subjectId, s.batchId]);
    if (!subj) throw badRequest("Subject does not belong to this batch.");
    const fac = await db.maybe("SELECT 1 FROM users WHERE id = $1 AND role = 'FACULTY' AND is_active", [s.facultyId]);
    if (!fac) throw badRequest("Choose an active faculty member.");
    const clash = await db.maybe<{ name: string }>(
      `SELECT b.name FROM timetable_slots t JOIN batches b ON b.id = t.batch_id
        WHERE t.faculty_id = $1 AND t.day_of_week = $2 AND t.period_number = $3 AND t.batch_id <> $4`,
      [s.facultyId, s.dayOfWeek, s.periodNumber, s.batchId],
    );
    if (clash) throw badRequest(`This faculty member already teaches ${clash.name} in that period.`);
    const r = await db.one<{ id: string }>(
      `INSERT INTO timetable_slots (batch_id, subject_id, faculty_id, day_of_week, period_number, session_type, start_time, end_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (batch_id, day_of_week, period_number)
       DO UPDATE SET subject_id = EXCLUDED.subject_id, faculty_id = EXCLUDED.faculty_id,
                     start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time
       RETURNING id`,
      [s.batchId, s.subjectId, s.facultyId, s.dayOfWeek, s.periodNumber, s.periodNumber <= 4 ? "FORENOON" : "AFTERNOON", s.startTime, s.endTime],
    );
    await audit(db, session.userId, "TIMETABLE_UPSERT", "timetable_slot", r.id, s);
    return { ok: true, id: r.id };
  });
});

export const DELETE = handler({ roles: ["ADMIN"] }, async ({ req, session }) => {
  const id = uuid.parse(((await readJson(req)) as { id?: string }).id);
  return withRls(session.actor, async (db) => {
    const n = await db.exec("DELETE FROM timetable_slots WHERE id = $1", [id]);
    if (n !== 1) throw notFound("Slot not found.");
    await audit(db, session.userId, "TIMETABLE_DELETE", "timetable_slot", id);
    return { ok: true };
  });
});
