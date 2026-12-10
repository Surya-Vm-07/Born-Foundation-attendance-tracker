import "server-only";
import type { Db } from "@/lib/db";
import { studentAggregates } from "./aggregate";
import { summarize } from "@/lib/attendance/calc";

export interface QueueClaim {
  id: string;
  studentId: string;
  registerNumber: string;
  studentName: string;
  batchName: string | null;
  claimType: "MEDICAL" | "CO_CURRICULAR" | "PERSONAL";
  startDate: string;
  endDate: string;
  reason: string;
  status: "PENDING" | "FACULTY_VERIFIED" | "APPROVED" | "REJECTED";
  submittedAt: string;
  hasAttachment: boolean;
  periodsEngaged: number | null;
  facultyRemarks: string | null;
  verifiedBy: string | null;
  adminRemarks: string | null;
  /** periods held for the student's batch inside the range */
  periodsInRange: number;
  /** periods the student was physically absent inside the range */
  absentInRange: number;
  currentPct: string;
  projectedPct: string;
}

export async function claimQueue(
  db: Db,
  opts: { statuses: QueueClaim["status"][]; onlyMyStudents?: boolean; limit?: number },
): Promise<QueueClaim[]> {
  const rows = await db.many<{
    id: string;
    student_id: string;
    register_number: string;
    full_name: string;
    batch_name: string | null;
    claim_type: QueueClaim["claimType"];
    start_date: string;
    end_date: string;
    reason: string;
    status: QueueClaim["status"];
    submitted_at: Date;
    has_attachment: boolean;
    periods_engaged: number | null;
    faculty_remarks: string | null;
    verified_by: string | null;
    admin_remarks: string | null;
    periods_in_range: number;
    absent_in_range: number;
  }>(
    `SELECT c.id, c.student_id, u.register_number, u.full_name, b.name AS batch_name, c.claim_type, c.start_date, c.end_date,
            c.reason, c.status, c.submitted_at, (c.attachment_url IS NOT NULL) AS has_attachment, c.periods_engaged,
            c.faculty_remarks, sd.full_name AS verified_by, c.admin_remarks,
            (SELECT count(*)::int FROM attendance_records r JOIN attendance_sessions s ON s.id = r.session_id
              WHERE r.student_id = c.student_id AND s.session_date BETWEEN c.start_date AND c.end_date) AS periods_in_range,
            (SELECT count(*)::int FROM attendance_records r JOIN attendance_sessions s ON s.id = r.session_id
              WHERE r.student_id = c.student_id AND r.status = 'ABSENT' AND s.session_date BETWEEN c.start_date AND c.end_date) AS absent_in_range
       FROM leave_claims c
       JOIN users u ON u.id = c.student_id
  LEFT JOIN enrollments e ON e.student_id = u.id
  LEFT JOIN batches b ON b.id = e.batch_id
  LEFT JOIN staff_directory sd ON sd.id = c.faculty_verified_by
      WHERE c.status = ANY($1::claim_status[])
        AND (NOT $2::boolean OR app_faculty_teaches_student(c.student_id))
   ORDER BY c.submitted_at ${opts.statuses.some((s) => s === "APPROVED" || s === "REJECTED") ? "DESC" : "ASC"}
      LIMIT $3`,
    [opts.statuses, !!opts.onlyMyStudents, opts.limit ?? 200],
  );
  if (rows.length === 0) return [];
  const aggs = new Map((await studentAggregates(db, { studentIds: [...new Set(rows.map((r) => r.student_id))] })).map((a) => [a.studentId, a]));
  return rows.map((r) => {
    const a = aggs.get(r.student_id);
    const counts = a?.summary.counts ?? { conducted: 0, present: 0, absent: 0, leave: 0 };
    // Projection if this claim were approved now (only uncovered absences inside the range move to L).
    const extra = r.status === "APPROVED" ? 0 : Math.min(r.absent_in_range, counts.absent);
    const projected = summarize({ ...counts, absent: counts.absent - extra, leave: counts.leave + extra });
    return {
      id: r.id,
      studentId: r.student_id,
      registerNumber: r.register_number,
      studentName: r.full_name,
      batchName: r.batch_name,
      claimType: r.claim_type,
      startDate: r.start_date,
      endDate: r.end_date,
      reason: r.reason,
      status: r.status,
      submittedAt: r.submitted_at.toISOString(),
      hasAttachment: r.has_attachment,
      periodsEngaged: r.periods_engaged,
      facultyRemarks: r.faculty_remarks,
      verifiedBy: r.verified_by,
      adminRemarks: r.admin_remarks,
      periodsInRange: r.periods_in_range,
      absentInRange: r.absent_in_range,
      currentPct: a?.summary.effectivePct ?? "—",
      projectedPct: projected.effectivePct,
    };
  });
}
