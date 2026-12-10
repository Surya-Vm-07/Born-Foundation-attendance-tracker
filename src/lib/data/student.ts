import "server-only";
import type { Db } from "@/lib/db";
import {
  addMark,
  effectiveMark,
  emptyCounts,
  isCovered,
  summarize,
  type Counts,
  type DateRange,
  type EffectiveMark,
  type RawStatus,
  type SummaryView,
} from "@/lib/attendance/calc";

export interface StudentProfile {
  id: string;
  registerNumber: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  guardianPhone: string | null;
  batchId: string | null;
  batchName: string | null;
  program: string | null;
  termName: string | null;
  termStart: string | null;
  termEnd: string | null;
}

export interface LogEntry {
  sessionId: string;
  date: string;
  period: number;
  sessionType: "FORENOON" | "AFTERNOON";
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  raw: RawStatus;
  mark: EffectiveMark;
  conductedBy: string | null;
  isSubstitute: boolean;
}

export interface SubjectRow {
  subjectId: string;
  code: string;
  name: string;
  faculty: string | null;
  summary: SummaryView;
}

export interface ClaimRow {
  id: string;
  claimType: "MEDICAL" | "CO_CURRICULAR" | "PERSONAL";
  startDate: string;
  endDate: string;
  reason: string;
  status: "PENDING" | "FACULTY_VERIFIED" | "APPROVED" | "REJECTED";
  periodsEngaged: number | null;
  facultyRemarks: string | null;
  adminRemarks: string | null;
  submittedAt: string;
  hasAttachment: boolean;
  verifiedBy: string | null;
}

export interface StudentReport {
  profile: StudentProfile;
  overall: SummaryView;
  subjects: SubjectRow[];
  log: LogEntry[];
  claims: ClaimRow[];
}

/**
 * Full KnowledgePro-style report. Visibility is enforced by RLS: a student or
 * parent asking for someone else's id gets `null` (rendered as 404), because
 * the users row itself is invisible to them.
 */
export async function getStudentReport(db: Db, studentId: string): Promise<StudentReport | null> {
  const p = await db.maybe<{
    id: string;
    register_number: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    guardian_phone: string | null;
    batch_id: string | null;
    batch_name: string | null;
    program: string | null;
    term_name: string | null;
    term_start: string | null;
    term_end: string | null;
  }>(
    `SELECT u.id, u.register_number, u.full_name, u.email, u.phone, u.guardian_phone,
            b.id AS batch_id, b.name AS batch_name, b.program, t.name AS term_name,
            t.start_date AS term_start, t.end_date AS term_end
       FROM users u
  LEFT JOIN enrollments e ON e.student_id = u.id
  LEFT JOIN batches b ON b.id = e.batch_id
  LEFT JOIN academic_terms t ON t.id = b.term_id
      WHERE u.id = $1 AND u.role = 'STUDENT'
   ORDER BY t.is_current DESC NULLS LAST
      LIMIT 1`,
    [studentId],
  );
  if (!p) return null;

  const [records, claims, subjects] = await Promise.all([
    db.many<{
      session_id: string;
      session_date: string;
      period_number: number;
      session_type: "FORENOON" | "AFTERNOON";
      status: RawStatus;
      subject_id: string;
      code: string;
      name: string;
      conducted_by: string | null;
      is_substitute: boolean;
    }>(
      `SELECT s.id AS session_id, s.session_date, s.period_number, s.session_type, r.status,
              sub.id AS subject_id, sub.code, sub.name, sd.full_name AS conducted_by, s.is_substitute
         FROM attendance_records r
         JOIN attendance_sessions s ON s.id = r.session_id
         JOIN subjects sub ON sub.id = s.subject_id
    LEFT JOIN staff_directory sd ON sd.id = s.conducted_by_faculty_id
        WHERE r.student_id = $1
     ORDER BY s.session_date, s.period_number`,
      [studentId],
    ),
    db.many<{
      id: string;
      claim_type: ClaimRow["claimType"];
      start_date: string;
      end_date: string;
      reason: string;
      status: ClaimRow["status"];
      periods_engaged: number | null;
      faculty_remarks: string | null;
      admin_remarks: string | null;
      submitted_at: Date;
      has_attachment: boolean;
      verified_by: string | null;
    }>(
      `SELECT c.id, c.claim_type, c.start_date, c.end_date, c.reason, c.status, c.periods_engaged,
              c.faculty_remarks, c.admin_remarks, c.submitted_at,
              (c.attachment_url IS NOT NULL) AS has_attachment, sd.full_name AS verified_by
         FROM leave_claims c
    LEFT JOIN staff_directory sd ON sd.id = c.faculty_verified_by
        WHERE c.student_id = $1
     ORDER BY c.submitted_at DESC`,
      [studentId],
    ),
    p.batch_id
      ? db.many<{ id: string; code: string; name: string; faculty: string | null }>(
          `SELECT sub.id, sub.code, sub.name, sd.full_name AS faculty
             FROM subjects sub LEFT JOIN staff_directory sd ON sd.id = sub.faculty_id
            WHERE sub.batch_id = $1 ORDER BY sub.code`,
          [p.batch_id],
        )
      : Promise.resolve([]),
  ]);

  const approved: DateRange[] = claims
    .filter((c) => c.status === "APPROVED")
    .map((c) => ({ start: c.start_date, end: c.end_date }));

  const overall = emptyCounts();
  const bySubject = new Map<string, Counts>();
  const log: LogEntry[] = records.map((r) => {
    const mark = effectiveMark(r.status, isCovered(r.session_date, approved));
    addMark(overall, mark);
    const c = bySubject.get(r.subject_id) ?? emptyCounts();
    addMark(c, mark);
    bySubject.set(r.subject_id, c);
    return {
      sessionId: r.session_id,
      date: r.session_date,
      period: r.period_number,
      sessionType: r.session_type,
      subjectId: r.subject_id,
      subjectCode: r.code,
      subjectName: r.name,
      raw: r.status,
      mark,
      conductedBy: r.conducted_by,
      isSubstitute: r.is_substitute,
    };
  });

  // Subjects from the batch, plus any subject that only appears in the log.
  const subjMeta = new Map(subjects.map((s) => [s.id, s]));
  for (const r of records) {
    if (!subjMeta.has(r.subject_id)) subjMeta.set(r.subject_id, { id: r.subject_id, code: r.code, name: r.name, faculty: null });
  }

  return {
    profile: {
      id: p.id,
      registerNumber: p.register_number,
      fullName: p.full_name,
      email: p.email,
      phone: p.phone,
      guardianPhone: p.guardian_phone,
      batchId: p.batch_id,
      batchName: p.batch_name,
      program: p.program,
      termName: p.term_name,
      termStart: p.term_start,
      termEnd: p.term_end,
    },
    overall: summarize(overall),
    subjects: [...subjMeta.values()].map((s) => ({
      subjectId: s.id,
      code: s.code,
      name: s.name,
      faculty: s.faculty,
      summary: summarize(bySubject.get(s.id) ?? emptyCounts()),
    })),
    log,
    claims: claims.map((c) => ({
      id: c.id,
      claimType: c.claim_type,
      startDate: c.start_date,
      endDate: c.end_date,
      reason: c.reason,
      status: c.status,
      periodsEngaged: c.periods_engaged,
      facultyRemarks: c.faculty_remarks,
      adminRemarks: c.admin_remarks,
      submittedAt: c.submitted_at.toISOString(),
      hasAttachment: c.has_attachment,
      verifiedBy: c.verified_by,
    })),
  };
}

/** Students a parent account is linked to (RLS also restricts this). */
export async function linkedStudents(db: Db, parentId: string) {
  return db.many<{ id: string; register_number: string; full_name: string; relation: string }>(
    `SELECT u.id, u.register_number, u.full_name, g.relation
       FROM guardian_links g JOIN users u ON u.id = g.student_id
      WHERE g.parent_id = $1 ORDER BY u.register_number`,
    [parentId],
  );
}
