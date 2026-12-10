import "server-only";
import type { Db } from "@/lib/db";
import { summarize, trailingAbsentStreak, type Counts, type SummaryView, type DayAbsence } from "@/lib/attendance/calc";

/**
 * SQL rule mirrored from calc.effectiveMark():
 *   L = raw LEAVE_APPROVED, or ABSENT on a date covered by an APPROVED claim.
 * Raw attendance_records are never mutated by claim approval.
 */
const COVERED = `EXISTS (SELECT 1 FROM leave_claims c
  WHERE c.student_id = r.student_id AND c.status = 'APPROVED'
    AND s.session_date BETWEEN c.start_date AND c.end_date)`;

export interface StudentAggregate {
  studentId: string;
  registerNumber: string;
  fullName: string;
  batchId: string;
  batchName: string;
  guardianPhone: string | null;
  summary: SummaryView;
}

export async function studentAggregates(
  db: Db,
  filter: { studentIds?: string[]; batchId?: string } = {},
): Promise<StudentAggregate[]> {
  const rows = await db.many<{
    id: string;
    register_number: string;
    full_name: string;
    guardian_phone: string | null;
    batch_id: string;
    batch_name: string;
    conducted: number;
    present: number;
    leave: number;
  }>(
    `SELECT u.id, u.register_number, u.full_name, u.guardian_phone, b.id AS batch_id, b.name AS batch_name,
            count(r.id)::int AS conducted,
            count(r.id) FILTER (WHERE r.status = 'PRESENT')::int AS present,
            count(r.id) FILTER (WHERE r.status = 'LEAVE_APPROVED' OR (r.status = 'ABSENT' AND ${COVERED}))::int AS leave
       FROM users u
       JOIN enrollments e ON e.student_id = u.id
       JOIN batches b ON b.id = e.batch_id
       JOIN academic_terms t ON t.id = b.term_id AND t.is_current
  LEFT JOIN attendance_sessions s ON s.batch_id = b.id
  LEFT JOIN attendance_records r ON r.session_id = s.id AND r.student_id = u.id
      WHERE u.role = 'STUDENT' AND u.is_active
        AND ($1::uuid[] IS NULL OR u.id = ANY($1::uuid[]))
        AND ($2::uuid IS NULL OR b.id = $2::uuid)
   GROUP BY u.id, b.id
   ORDER BY u.register_number`,
    [filter.studentIds ?? null, filter.batchId ?? null],
  );
  return rows.map((r) => {
    const counts: Counts = {
      conducted: r.conducted,
      present: r.present,
      leave: r.leave,
      absent: r.conducted - r.present - r.leave,
    };
    return {
      studentId: r.id,
      registerNumber: r.register_number,
      fullName: r.full_name,
      batchId: r.batch_id,
      batchName: r.batch_name,
      guardianPhone: r.guardian_phone,
      summary: summarize(counts),
    };
  });
}

/** Per-student class-day absence map, used by the 14-day consecutive-absence flag. */
export async function absenceStreaks(
  db: Db,
  studentIds?: string[],
): Promise<Map<string, ReturnType<typeof trailingAbsentStreak>>> {
  const rows = await db.many<{ student_id: string; day: string; all_absent: boolean }>(
    `SELECT r.student_id, s.session_date AS day,
            bool_and(r.status = 'ABSENT' AND NOT ${COVERED}) AS all_absent
       FROM attendance_records r
       JOIN attendance_sessions s ON s.id = r.session_id
      WHERE ($1::uuid[] IS NULL OR r.student_id = ANY($1::uuid[]))
   GROUP BY r.student_id, s.session_date`,
    [studentIds ?? null],
  );
  const byStudent = new Map<string, DayAbsence[]>();
  for (const r of rows) {
    const list = byStudent.get(r.student_id) ?? [];
    list.push({ date: r.day, allAbsent: r.all_absent });
    byStudent.set(r.student_id, list);
  }
  const out = new Map<string, ReturnType<typeof trailingAbsentStreak>>();
  for (const [id, days] of byStudent) out.set(id, trailingAbsentStreak(days));
  return out;
}
