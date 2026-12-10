import { handler } from "@/lib/api";
import { withRls } from "@/lib/db";
import { lookbackDays } from "@/lib/data/faculty";
import { istNow, addDays } from "@/lib/time";

/** Manual mode choices: batches/subjects the caller teaches (admin: all), period bell times, co-teachers. */
export const GET = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ session }) => {
  return withRls(session.actor, async (db) => {
    const isAdmin = session.role === "ADMIN";
    const subjects = await db.many<{ id: string; code: string; name: string; batch_id: string; batch_name: string; term_start: string }>(
      `SELECT DISTINCT sub.id, sub.code, sub.name, b.id AS batch_id, b.name AS batch_name, t.start_date AS term_start
         FROM subjects sub
         JOIN batches b ON b.id = sub.batch_id
         JOIN academic_terms t ON t.id = b.term_id AND t.is_current
        WHERE $2::boolean OR sub.faculty_id = $1
           OR EXISTS (SELECT 1 FROM timetable_slots ts WHERE ts.subject_id = sub.id AND ts.faculty_id = $1)
     ORDER BY b.name, sub.code`,
      [session.userId, isAdmin],
    );
    const batches = new Map<string, { id: string; name: string; termStart: string; subjects: { id: string; code: string; name: string }[] }>();
    for (const s of subjects) {
      const b = batches.get(s.batch_id) ?? { id: s.batch_id, name: s.batch_name, termStart: s.term_start, subjects: [] };
      b.subjects.push({ id: s.id, code: s.code, name: s.name });
      batches.set(s.batch_id, b);
    }
    const periods = await db.many<{ period_number: number; start_time: string; end_time: string }>(
      `SELECT period_number, min(start_time)::text AS start_time, min(end_time)::text AS end_time
         FROM timetable_slots GROUP BY period_number ORDER BY period_number`,
    );
    const colleagues = await db.many<{ id: string; full_name: string }>(
      "SELECT id, full_name FROM users WHERE role = 'FACULTY' AND is_active AND id <> $1 ORDER BY full_name",
      [session.userId],
    );
    const today = istNow().date;
    const lb = await lookbackDays(db);
    return {
      today,
      minDate: isAdmin ? null : addDays(today, -lb),
      batches: [...batches.values()],
      periods: [1, 2, 3, 4, 5, 6].map((p) => {
        const r = periods.find((x) => x.period_number === p);
        return { period: p, session: p <= 4 ? "FORENOON" : "AFTERNOON", start: r?.start_time.slice(0, 5) ?? null, end: r?.end_time.slice(0, 5) ?? null };
      }),
      colleagues: colleagues.map((c) => ({ id: c.id, name: c.full_name })),
    };
  });
});
