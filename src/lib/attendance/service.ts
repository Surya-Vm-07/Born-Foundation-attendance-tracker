import "server-only";
import type { Db } from "@/lib/db";
import type { AppSession } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { badRequest, conflict, forbidden, HttpError, notFound } from "@/lib/api";
import { slotFor, batchRoster, lookbackDays } from "@/lib/data/faculty";
import { dayOfWeek, diffDays, formatDate, formatInstant, istNow } from "@/lib/time";
import type { SubmitAttendanceInput } from "@/lib/validation";

/** Faculty may submit a timetabled period from 10 minutes before it starts. */
export const EARLY_ENTRY_MINUTES = 10;

const sessionTypeOf = (p: number) => (p <= 4 ? "FORENOON" : "AFTERNOON");

interface BatchInfo {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}

async function loadBatch(db: Db, batchId: string): Promise<BatchInfo> {
  const b = await db.maybe<BatchInfo>(
    `SELECT b.id, b.name, t.start_date, t.end_date FROM batches b JOIN academic_terms t ON t.id = b.term_id WHERE b.id = $1`,
    [batchId],
  );
  if (!b) throw notFound("Batch not found.");
  return b;
}

async function teachesSubject(db: Db, facultyId: string, subjectId: string): Promise<boolean> {
  const r = await db.maybe<{ ok: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM subjects WHERE id = $2 AND faculty_id = $1)
         OR EXISTS (SELECT 1 FROM timetable_slots WHERE subject_id = $2 AND faculty_id = $1) AS ok`,
    [facultyId, subjectId],
  );
  return !!r?.ok;
}

export interface SubmitResult {
  sessionIds: string[];
  replayed: boolean;
  rosterSize: number;
  absentCount: number;
  studentIds: string[];
}

/**
 * Create attendance for one class (1..n periods). All server-side rules live
 * here; the client is never trusted for batch/subject/period ownership or the
 * roster. The whole submission is one transaction.
 */
export async function submitAttendance(db: Db, s: AppSession, input: SubmitAttendanceInput): Promise<SubmitResult> {
  const now = istNow();
  const isAdmin = s.role === "ADMIN";

  // Idempotent replay: a double-tap or a retry after a dropped response.
  const replay = await db.many<{ id: string }>(
    "SELECT id FROM attendance_sessions WHERE client_request_id = $1 AND conducted_by_faculty_id = $2",
    [input.clientRequestId, s.userId],
  );
  if (replay.length > 0) {
    return { sessionIds: replay.map((r) => r.id), replayed: true, rosterSize: 0, absentCount: input.absentStudentIds.length, studentIds: [] };
  }

  // ---- date rules (IST)
  if (input.date > now.date) throw badRequest("Attendance cannot be entered for a future date.");
  if (dayOfWeek(input.date) === 7) throw badRequest("Sunday is not a working day.");
  const batch = await loadBatch(db, input.batchId);
  if (input.date < batch.start_date || input.date > batch.end_date) {
    throw badRequest(`Date is outside the academic term (${formatDate(batch.start_date)} – ${formatDate(batch.end_date)}).`);
  }
  const lookback = await lookbackDays(db);
  if (!isAdmin && diffDays(input.date, now.date) > lookback) {
    throw badRequest(`Attendance older than ${lookback} days can only be entered by an administrator.`);
  }

  const subject = await db.maybe<{ id: string; batch_id: string; code: string }>(
    "SELECT id, batch_id, code FROM subjects WHERE id = $1",
    [input.subjectId],
  );
  if (!subject || subject.batch_id !== input.batchId) throw badRequest("Subject does not belong to this batch.");

  // ---- per-mode authorisation, resolved against the timetable
  const periods = [...input.periods].sort((a, b) => a - b);
  let scheduledFacultyId: string | null = null;

  if (input.mode === "SUBSTITUTE") {
    if (!s.canSubstitute && !isAdmin) throw forbidden("You are not permitted to take substitute classes. Ask the coordinator to enable it.");
    const slot = await slotFor(db, input.batchId, input.date, periods[0]);
    if (!slot || slot.subjectId !== input.subjectId) throw badRequest("No timetabled class matches this substitute entry.");
    if (slot.facultyId === s.userId) throw badRequest("This is your own class — use Automatic or Manual mode.");
    const dept = await db.maybe<{ department: string | null }>("SELECT department FROM users WHERE id = $1", [slot.facultyId]);
    if (!isAdmin && (!dept?.department || dept.department !== s.department)) {
      throw forbidden("Substitutes must belong to the same department/program as the scheduled teacher.");
    }
    if (diffDays(input.date, now.date) > 1 && !isAdmin) throw badRequest("Substitute entries are allowed only for today or yesterday.");
    scheduledFacultyId = slot.facultyId;
  } else {
    if (input.mode === "AUTOMATIC" && input.date !== now.date) throw badRequest("Automatic mode is for today's classes only.");
    if (!isAdmin && !(await teachesSubject(db, s.userId, input.subjectId))) {
      throw forbidden("You are not assigned to this subject. Use Substitute mode for a colleague's class.");
    }
    if (input.mode === "MANUAL") {
      const types = new Set(periods.map(sessionTypeOf));
      if (types.size > 1) throw badRequest("Select periods from one session (Forenoon 1–4 or Afternoon 5–6).");
    }
    for (const p of periods) {
      const slot = await slotFor(db, input.batchId, input.date, p);
      if (slot) {
        if (slot.subjectId !== input.subjectId) {
          throw badRequest(`Period ${p} is timetabled for ${slot.subjectCode}${slot.facultyName ? ` (${slot.facultyName})` : ""}. Use Substitute mode for that class.`);
        }
        if (slot.facultyId !== s.userId && !isAdmin) {
          throw forbidden(`Period ${p} belongs to ${slot.facultyName ?? "another teacher"}. Use Substitute mode.`);
        }
        if (input.date === now.date && !isAdmin) {
          const [h, m] = slot.startTime.split(":").map(Number);
          if (h * 60 + m - EARLY_ENTRY_MINUTES > now.minutes) {
            throw badRequest(`Period ${p} starts at ${slot.startTime}. Attendance opens ${EARLY_ENTRY_MINUTES} minutes before class.`);
          }
        }
        scheduledFacultyId ??= slot.facultyId;
      }
      // No slot => extra/remedial period: allowed for the subject's own teacher.
    }
    scheduledFacultyId ??= s.userId;
  }

  // ---- roster is authoritative from the database
  const roster = await batchRoster(db, input.batchId);
  if (roster.length === 0) throw badRequest("This batch has no enrolled students.");
  const rosterIds = new Set(roster.map((r) => r.id));
  const stray = input.absentStudentIds.filter((id) => !rosterIds.has(id));
  if (stray.length) throw badRequest("Some selected students are not enrolled in this batch.");
  const absent = new Set(input.absentStudentIds);

  // ---- co-teachers: active faculty, not self
  let coTeachers: string[] = [];
  if (input.coTeacherIds.length) {
    const ok = await db.many<{ id: string }>(
      "SELECT id FROM users WHERE id = ANY($1::uuid[]) AND role = 'FACULTY' AND is_active AND id <> $2",
      [input.coTeacherIds, s.userId],
    );
    if (ok.length !== new Set(input.coTeacherIds).size) throw badRequest("Invalid co-teacher selection.");
    coTeachers = ok.map((r) => r.id);
  }

  // ---- write: duplicate (batch, subject, date, period) is rejected by UNIQUE constraints
  const sessionIds: string[] = [];
  for (const p of periods) {
    const row = await db.maybe<{ id: string }>(
      `INSERT INTO attendance_sessions
         (batch_id, subject_id, conducted_by_faculty_id, scheduled_faculty_id, is_substitute, entry_mode,
          session_date, period_number, session_type, client_request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        input.batchId,
        input.subjectId,
        s.userId,
        scheduledFacultyId,
        input.mode === "SUBSTITUTE",
        input.mode,
        input.date,
        p,
        sessionTypeOf(p),
        input.clientRequestId,
      ],
    );
    if (!row) {
      const existing = await db.maybe<{ name: string | null; submitted_at: Date; code: string }>(
        `SELECT sd.full_name AS name, s.submitted_at, sub.code FROM attendance_sessions s
           JOIN subjects sub ON sub.id = s.subject_id
      LEFT JOIN staff_directory sd ON sd.id = s.conducted_by_faculty_id
          WHERE s.batch_id = $1 AND s.session_date = $2 AND s.period_number = $3`,
        [input.batchId, input.date, p],
      );
      throw conflict(
        `Attendance for ${batch.name}, period ${p} on ${formatDate(input.date)} was already submitted` +
          (existing ? ` (${existing.code}) by ${existing.name ?? "another user"} at ${formatInstant(existing.submitted_at)}.` : "."),
        { period: p },
      );
    }
    sessionIds.push(row.id);
  }

  const studentIds = roster.map((r) => r.id);
  const statuses = roster.map((r) => (absent.has(r.id) ? "ABSENT" : "PRESENT"));
  for (const sid of sessionIds) {
    await db.exec(
      `INSERT INTO attendance_records (session_id, student_id, status)
       SELECT $1, u, st::attendance_status FROM unnest($2::uuid[], $3::text[]) AS x(u, st)`,
      [sid, studentIds, statuses],
    );
    for (const ct of coTeachers) {
      await db.exec("INSERT INTO session_co_teachers (session_id, faculty_id) VALUES ($1, $2)", [sid, ct]);
    }
  }

  await audit(db, s.userId, "ATTENDANCE_SUBMIT", "attendance_session", sessionIds[0], {
    sessionIds,
    mode: input.mode,
    batch: batch.name,
    subject: subject.code,
    date: input.date,
    periods,
    rosterSize: roster.length,
    absentStudentIds: [...absent],
    scheduledFacultyId,
    coTeachers,
  });

  return { sessionIds, replayed: false, rosterSize: roster.length, absentCount: absent.size, studentIds };
}

export interface SessionDetail {
  id: string;
  date: string;
  period: number;
  sessionType: string;
  entryMode: string;
  isSubstitute: boolean;
  submittedAt: string;
  updatedAt: string;
  batchId: string;
  batchName: string;
  subjectCode: string;
  subjectName: string;
  conductedBy: string | null;
  conductedById: string;
  scheduledName: string | null;
  coTeachers: string[];
  editable: boolean;
  editableUntil: string | null;
  records: { studentId: string; registerNumber: string; fullName: string; status: "PRESENT" | "ABSENT" | "LEAVE_APPROVED" }[];
}

export async function getSessionDetail(db: Db, s: AppSession, id: string): Promise<SessionDetail> {
  const row = await db.maybe<{
    id: string;
    session_date: string;
    period_number: number;
    session_type: string;
    entry_mode: string;
    is_substitute: boolean;
    submitted_at: Date;
    updated_at: Date;
    batch_id: string;
    batch_name: string;
    code: string;
    name: string;
    conducted_by: string | null;
    conducted_by_faculty_id: string;
    scheduled_name: string | null;
    writable: boolean;
    window_hours: number | null;
  }>(
    `SELECT s.id, s.session_date, s.period_number, s.session_type, s.entry_mode, s.is_substitute, s.submitted_at, s.updated_at,
            b.id AS batch_id, b.name AS batch_name, sub.code, sub.name, con.full_name AS conducted_by, s.conducted_by_faculty_id,
            sch.full_name AS scheduled_name, app_session_writable(s.id) AS writable,
            app_setting_int('attendance_edit_window_hours') AS window_hours
       FROM attendance_sessions s
       JOIN batches b ON b.id = s.batch_id
       JOIN subjects sub ON sub.id = s.subject_id
  LEFT JOIN staff_directory con ON con.id = s.conducted_by_faculty_id
  LEFT JOIN staff_directory sch ON sch.id = s.scheduled_faculty_id
      WHERE s.id = $1`,
    [id],
  );
  if (!row) throw notFound("Attendance session not found.");
  const [records, co] = await Promise.all([
    db.many<{ student_id: string; register_number: string; full_name: string; status: "PRESENT" | "ABSENT" | "LEAVE_APPROVED" }>(
      `SELECT r.student_id, u.register_number, u.full_name, r.status
         FROM attendance_records r JOIN users u ON u.id = r.student_id
        WHERE r.session_id = $1 ORDER BY u.register_number`,
      [id],
    ),
    db.many<{ full_name: string }>(
      "SELECT sd.full_name FROM session_co_teachers ct JOIN staff_directory sd ON sd.id = ct.faculty_id WHERE ct.session_id = $1",
      [id],
    ),
  ]);
  const until = new Date(row.submitted_at.getTime() + (row.window_hours ?? 24) * 3_600_000);
  return {
    id: row.id,
    date: row.session_date,
    period: row.period_number,
    sessionType: row.session_type,
    entryMode: row.entry_mode,
    isSubstitute: row.is_substitute,
    submittedAt: row.submitted_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    batchId: row.batch_id,
    batchName: row.batch_name,
    subjectCode: row.code,
    subjectName: row.name,
    conductedBy: row.conducted_by,
    conductedById: row.conducted_by_faculty_id,
    scheduledName: row.scheduled_name,
    coTeachers: co.map((c) => c.full_name),
    editable: row.writable,
    editableUntil: s.role === "ADMIN" ? null : until.toISOString(),
    records: records.map((r) => ({ studentId: r.student_id, registerNumber: r.register_number, fullName: r.full_name, status: r.status })),
  };
}

/** Correct a submitted session inside the edit window. Every change is audited with before/after. */
export async function editAttendance(
  db: Db,
  s: AppSession,
  id: string,
  absentIds: string[],
  reason: string,
): Promise<{ changed: number; studentIds: string[] }> {
  const detail = await getSessionDetail(db, s, id);
  if (!detail.editable) {
    throw new HttpError(
      403,
      s.role === "FACULTY" && detail.conductedById === s.userId
        ? "The edit window for this attendance has closed. Contact the program coordinator for a correction."
        : "Only the teacher who took this attendance (or an administrator) can correct it.",
      "LOCKED",
    );
  }
  const known = new Set(detail.records.map((r) => r.studentId));
  if (absentIds.some((x) => !known.has(x))) throw badRequest("Some students are not part of this session.");
  const target = new Set(absentIds);
  const changes = detail.records
    .filter((r) => r.status !== "LEAVE_APPROVED")
    .map((r) => ({ id: r.studentId, reg: r.registerNumber, from: r.status, to: target.has(r.studentId) ? "ABSENT" : "PRESENT" }))
    .filter((c) => c.from !== c.to);
  if (changes.length === 0) return { changed: 0, studentIds: [] };

  for (const c of changes) {
    const n = await db.exec("UPDATE attendance_records SET status = $3 WHERE session_id = $1 AND student_id = $2", [id, c.id, c.to]);
    if (n !== 1) throw forbidden("The edit was refused by the attendance lock.");
  }
  await db.exec("UPDATE attendance_sessions SET updated_at = now() WHERE id = $1", [id]);
  await audit(db, s.userId, "ATTENDANCE_EDIT", "attendance_session", id, {
    reason,
    date: detail.date,
    period: detail.period,
    batch: detail.batchName,
    subject: detail.subjectCode,
    changes,
  });
  return { changed: changes.length, studentIds: changes.map((c) => c.id) };
}

