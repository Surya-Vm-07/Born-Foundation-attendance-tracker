import { handler, badRequest } from "@/lib/api";
import { withRls } from "@/lib/db";
import { addDays, dayOfWeek, istNow, isISODate } from "@/lib/time";
import { toSlot } from "@/lib/data/faculty";

/** Substitute mode: same-department colleagues' classes on a date that still need attendance. */
export const GET = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ req, session }) => {
  const today = istNow().date;
  const date = req.nextUrl.searchParams.get("date") ?? today;
  if (!isISODate(date)) throw badRequest("Invalid date.");
  if (session.role !== "ADMIN" && (date > today || date < addDays(today, -1))) throw badRequest("Substitute entries are allowed only for today or yesterday.");
  if (!session.canSubstitute && session.role !== "ADMIN") {
    return { allowed: false, reason: "Substitute permission is not enabled for your account. Ask the program coordinator.", slots: [] };
  }
  if (!session.department && session.role !== "ADMIN") {
    return { allowed: false, reason: "Your account has no department set, so substitute eligibility cannot be checked.", slots: [] };
  }
  const rows = await withRls(session.actor, (db) =>
    db.many(
      `SELECT t.id AS slot_id, t.day_of_week, t.period_number, t.session_type, t.start_time::text, t.end_time::text,
              b.id AS batch_id, b.name AS batch_name, sub.id AS subject_id, sub.code AS subject_code, sub.name AS subject_name,
              t.faculty_id, u.full_name AS faculty_name
         FROM timetable_slots t
         JOIN batches b ON b.id = t.batch_id
         JOIN academic_terms at ON at.id = b.term_id AND at.is_current
         JOIN subjects sub ON sub.id = t.subject_id
         JOIN users u ON u.id = t.faculty_id
        WHERE t.day_of_week = $1 AND t.faculty_id <> $2
          AND ($3::text IS NULL OR u.department = $3)
          AND NOT EXISTS (SELECT 1 FROM attendance_sessions s WHERE s.batch_id = t.batch_id AND s.session_date = $4 AND s.period_number = t.period_number)
     ORDER BY t.period_number`,
      [dayOfWeek(date), session.userId, session.role === "ADMIN" ? null : session.department, date],
    ),
  );
  // toSlot's input type is the shared slot row shape
  return { allowed: true, date, slots: rows.map((r) => toSlot(r as Parameters<typeof toSlot>[0])) };
});
