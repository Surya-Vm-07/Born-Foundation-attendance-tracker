import "server-only";
import type { Db } from "@/lib/db";
import { addDays, dayOfWeek, istNow, type ISODate } from "@/lib/time";

export interface SlotView {
  slotId: string;
  dayOfWeek: number;
  period: number;
  sessionType: "FORENOON" | "AFTERNOON";
  startTime: string;
  endTime: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  facultyId: string;
  facultyName: string | null;
}

const SLOT_SELECT = `
  SELECT t.id AS slot_id, t.day_of_week, t.period_number, t.session_type, t.start_time::text, t.end_time::text,
         b.id AS batch_id, b.name AS batch_name, sub.id AS subject_id, sub.code AS subject_code,
         sub.name AS subject_name, t.faculty_id, sd.full_name AS faculty_name
    FROM timetable_slots t
    JOIN batches b ON b.id = t.batch_id
    JOIN academic_terms at ON at.id = b.term_id AND at.is_current
    JOIN subjects sub ON sub.id = t.subject_id
    LEFT JOIN staff_directory sd ON sd.id = t.faculty_id`;

type SlotRow = {
  slot_id: string;
  day_of_week: number;
  period_number: number;
  session_type: "FORENOON" | "AFTERNOON";
  start_time: string;
  end_time: string;
  batch_id: string;
  batch_name: string;
  subject_id: string;
  subject_code: string;
  subject_name: string;
  faculty_id: string;
  faculty_name: string | null;
};

export function toSlot(r: SlotRow): SlotView {
  return {
    slotId: r.slot_id,
    dayOfWeek: r.day_of_week,
    period: r.period_number,
    sessionType: r.session_type,
    startTime: r.start_time.slice(0, 5),
    endTime: r.end_time.slice(0, 5),
    batchId: r.batch_id,
    batchName: r.batch_name,
    subjectId: r.subject_id,
    subjectCode: r.subject_code,
    subjectName: r.subject_name,
    facultyId: r.faculty_id,
    facultyName: r.faculty_name,
  };
}

export async function facultyTimetable(db: Db, facultyId: string): Promise<SlotView[]> {
  const rows = await db.many<SlotRow>(`${SLOT_SELECT} WHERE t.faculty_id = $1 ORDER BY t.day_of_week, t.period_number`, [facultyId]);
  return rows.map(toSlot);
}

export async function batchTimetable(db: Db, batchId: string): Promise<SlotView[]> {
  const rows = await db.many<SlotRow>(`${SLOT_SELECT} WHERE t.batch_id = $1 ORDER BY t.day_of_week, t.period_number`, [batchId]);
  return rows.map(toSlot);
}

export async function slotById(db: Db, slotId: string): Promise<SlotView | null> {
  const r = await db.maybe<SlotRow>(`${SLOT_SELECT} WHERE t.id = $1`, [slotId]);
  return r ? toSlot(r) : null;
}

export async function slotFor(db: Db, batchId: string, date: ISODate, period: number): Promise<SlotView | null> {
  const r = await db.maybe<SlotRow>(`${SLOT_SELECT} WHERE t.batch_id = $1 AND t.day_of_week = $2 AND t.period_number = $3`, [
    batchId,
    dayOfWeek(date),
    period,
  ]);
  return r ? toSlot(r) : null;
}

export interface DaySlotStatus extends SlotView {
  sessionId: string | null;
  submittedBy: string | null;
  state: "SUBMITTED" | "PENDING" | "UPCOMING";
  isCurrent: boolean;
}

/** A faculty member's classes on `date` with live submission state (Automatic mode + home screen). */
export async function facultyDay(db: Db, facultyId: string, date: ISODate): Promise<DaySlotStatus[]> {
  const now = istNow();
  const rows = await db.many<SlotRow>(
    `${SLOT_SELECT} WHERE t.faculty_id = $1 AND t.day_of_week = $2 ORDER BY t.period_number`,
    [facultyId, dayOfWeek(date)],
  );
  if (rows.length === 0) return [];
  const sessions = await db.many<{ period_number: number; batch_id: string; id: string; name: string | null }>(
    `SELECT s.period_number, s.batch_id, s.id, sd.full_name AS name
       FROM attendance_sessions s LEFT JOIN staff_directory sd ON sd.id = s.conducted_by_faculty_id
      WHERE s.session_date = $1::date AND s.batch_id = ANY($2::uuid[])`,
    [date, [...new Set(rows.map((r) => r.batch_id))]],
  );
  const key = (b: string, p: number) => `${b}:${p}`;
  const sMap = new Map(sessions.map((s) => [key(s.batch_id, s.period_number), s]));
  return rows.map((r) => {
    const slot = toSlot(r);
    const s = sMap.get(key(r.batch_id, r.period_number));
    const started = date < now.date || (date === now.date && slot.startTime <= now.time);
    const isCurrent = date === now.date && slot.startTime <= now.time && now.time < slot.endTime;
    return {
      ...slot,
      sessionId: s?.id ?? null,
      submittedBy: s?.name ?? null,
      state: s ? "SUBMITTED" : started ? "PENDING" : "UPCOMING",
      isCurrent,
    };
  });
}

export interface PendingItem {
  date: string;
  slotId: string;
  period: number;
  startTime: string;
  endTime: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  facultyName: string | null;
}

/** Timetabled periods that have started but have no attendance (null facultyId = everyone, for admin). */
export async function pendingAttendance(db: Db, facultyId: string | null, lookbackDays: number): Promise<PendingItem[]> {
  const now = istNow();
  const from = addDays(now.date, -lookbackDays);
  const rows = await db.many<{
    day: string;
    slot_id: string;
    period_number: number;
    start_time: string;
    end_time: string;
    batch_id: string;
    batch_name: string;
    subject_id: string;
    code: string;
    name: string;
    faculty_name: string | null;
  }>(
    `WITH d AS (SELECT gs::date AS day FROM generate_series($2::date, $3::date, interval '1 day') gs)
     SELECT d.day, t.id AS slot_id, t.period_number, t.start_time::text, t.end_time::text,
            b.id AS batch_id, b.name AS batch_name, sub.id AS subject_id, sub.code, sub.name,
            sd.full_name AS faculty_name
       FROM d
       JOIN timetable_slots t ON t.day_of_week = extract(isodow FROM d.day)
       JOIN batches b ON b.id = t.batch_id
       JOIN academic_terms at ON at.id = b.term_id AND at.is_current AND d.day BETWEEN at.start_date AND at.end_date
       JOIN subjects sub ON sub.id = t.subject_id
  LEFT JOIN staff_directory sd ON sd.id = t.faculty_id
      WHERE ($1::uuid IS NULL OR t.faculty_id = $1::uuid)
        AND (d.day < $3::date OR t.start_time <= $4::time)
        AND NOT EXISTS (SELECT 1 FROM attendance_sessions s
                         WHERE s.batch_id = t.batch_id AND s.session_date = d.day AND s.period_number = t.period_number)
   ORDER BY d.day DESC, t.period_number`,
    [facultyId, from, now.date, now.time],
  );
  return rows.map((r) => ({
    date: r.day,
    slotId: r.slot_id,
    period: r.period_number,
    startTime: r.start_time.slice(0, 5),
    endTime: r.end_time.slice(0, 5),
    batchId: r.batch_id,
    batchName: r.batch_name,
    subjectId: r.subject_id,
    subjectCode: r.code,
    subjectName: r.name,
    facultyName: r.faculty_name,
  }));
}

export async function lookbackDays(db: Db): Promise<number> {
  const r = await db.maybe<{ value: string }>("SELECT value FROM app_settings WHERE key = 'pending_lookback_days'");
  return Math.min(60, Math.max(1, Number(r?.value ?? 14)));
}

export async function editWindowHours(db: Db): Promise<number> {
  const r = await db.maybe<{ value: string }>("SELECT value FROM app_settings WHERE key = 'attendance_edit_window_hours'");
  return Number(r?.value ?? 24);
}

export interface SlipRow {
  id: string;
  date: string;
  period: number;
  entryMode: "AUTOMATIC" | "MANUAL" | "SUBSTITUTE";
  isSubstitute: boolean;
  submittedAt: string;
  batchName: string;
  subjectCode: string;
  subjectName: string;
  scheduledName: string | null;
  conductedName: string | null;
  total: number;
  present: number;
  absent: number;
  role: "CONDUCTOR" | "CO_TEACHER";
}

export async function attendanceSlips(
  db: Db,
  facultyId: string | null,
  range: { from: ISODate; to: ISODate },
): Promise<SlipRow[]> {
  const rows = await db.many<{
    id: string;
    session_date: string;
    period_number: number;
    entry_mode: SlipRow["entryMode"];
    is_substitute: boolean;
    submitted_at: Date;
    batch_name: string;
    code: string;
    name: string;
    scheduled_name: string | null;
    conducted_name: string | null;
    total: number;
    present: number;
    absent: number;
    is_conductor: boolean;
  }>(
    `SELECT s.id, s.session_date, s.period_number, s.entry_mode, s.is_substitute, s.submitted_at,
            b.name AS batch_name, sub.code, sub.name, sch.full_name AS scheduled_name, con.full_name AS conducted_name,
            count(r.id)::int AS total,
            count(r.id) FILTER (WHERE r.status = 'PRESENT')::int AS present,
            count(r.id) FILTER (WHERE r.status = 'ABSENT')::int AS absent,
            ($1::uuid IS NULL OR s.conducted_by_faculty_id = $1::uuid) AS is_conductor
       FROM attendance_sessions s
       JOIN batches b ON b.id = s.batch_id
       JOIN subjects sub ON sub.id = s.subject_id
  LEFT JOIN staff_directory sch ON sch.id = s.scheduled_faculty_id
  LEFT JOIN staff_directory con ON con.id = s.conducted_by_faculty_id
  LEFT JOIN attendance_records r ON r.session_id = s.id
      WHERE s.session_date BETWEEN $2::date AND $3::date
        AND ($1::uuid IS NULL OR s.conducted_by_faculty_id = $1::uuid
             OR EXISTS (SELECT 1 FROM session_co_teachers ct WHERE ct.session_id = s.id AND ct.faculty_id = $1::uuid))
   GROUP BY s.id, b.name, sub.code, sub.name, sch.full_name, con.full_name
   ORDER BY s.session_date DESC, s.period_number DESC`,
    [facultyId, range.from, range.to],
  );
  return rows.map((r) => ({
    id: r.id,
    date: r.session_date,
    period: r.period_number,
    entryMode: r.entry_mode,
    isSubstitute: r.is_substitute,
    submittedAt: r.submitted_at.toISOString(),
    batchName: r.batch_name,
    subjectCode: r.code,
    subjectName: r.name,
    scheduledName: r.scheduled_name,
    conductedName: r.conducted_name,
    total: r.total,
    present: r.present,
    absent: r.absent,
    role: r.is_conductor ? "CONDUCTOR" : "CO_TEACHER",
  }));
}

export async function batchRoster(db: Db, batchId: string) {
  return db.many<{ id: string; register_number: string; full_name: string }>(
    `SELECT u.id, u.register_number, u.full_name
       FROM enrollments e JOIN users u ON u.id = e.student_id
      WHERE e.batch_id = $1 AND u.is_active AND u.role = 'STUDENT'
   ORDER BY u.register_number`,
    [batchId],
  );
}
