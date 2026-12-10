/**
 * Realistic demo data for Born Foundation (run as the DB owner):
 *   npm run db:seed            # refuses to wipe a database that already has users
 *   npm run db:seed -- --reset # wipes and reseeds (never in production)
 *
 * 1 admin, 3 faculty, 20 students (+2 guardians), one Mon–Sat timetable and the
 * last 18 working days (3 weeks) of attendance before today (IST), with edge cases:
 *   BF26SD001  96%  safe, 5 marks
 *   BF26SD002  85%  borderline (91/107 = 85.04%), 3 marks, can miss 0
 *   BF26SD003  78%  warning, PENDING medical claim covering 2 full days
 *   BF26SD004  68%  critical — leave/claim submission blocked
 *   BF26SD005  14+  consecutive class days absent (flagged)
 * plus an APPROVED co-curricular claim (L marks), a FACULTY_VERIFIED claim
 * waiting for the coordinator, a REJECTED claim, one substitute class, one
 * co-taught class, and yesterday's last period left un-submitted (Pending queue).
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { Client } from "pg";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createHash } from "node:crypto";
import { addDays, dayOfWeek, istNow } from "../src/lib/time";
import { summarize, emptyCounts, addMark } from "../src/lib/attendance/calc";

const PASSWORD = process.env.SEED_PASSWORD ?? "BornDemo@2026";

function prng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = prng(20261210);
const pick = <T,>(arr: T[], n: number): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
};

const PERIODS = [
  { p: 1, start: "09:00", end: "09:50" },
  { p: 2, start: "09:50", end: "10:40" },
  { p: 3, start: "11:00", end: "11:50" },
  { p: 4, start: "11:50", end: "12:40" },
  { p: 5, start: "13:30", end: "14:20" },
  { p: 6, start: "14:20", end: "15:10" },
];

const STUDENT_NAMES = [
  "Aarav Sharma", "Diya Patel", "Karthik Nair", "Sneha Reddy", "Rohan Das",
  "Ishita Banerjee", "Mohammed Irfan", "Priya Menon", "Arjun Singh", "Kavya Iyer",
  "Siddharth Joshi", "Ananya Gupta", "Vikram Rathod", "Lakshmi Pillai", "Farhan Qureshi",
  "Meghna Bose", "Tenzin Norbu", "Pooja Yadav", "Nikhil Kulkarni", "Zoya Khan",
];

async function main() {
  const reset = process.argv.includes("--reset");
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--i-know-this-is-production")) {
    throw new Error("Refusing to seed with NODE_ENV=production.");
  }
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("Set DATABASE_OWNER_URL");
  const db = new Client({
    connectionString: url,
    ssl: process.env.PG_SSL === "no-verify" ? { rejectUnauthorized: false } : process.env.PG_SSL === "require" ? true : undefined,
  });
  await db.connect();
  const q = (sql: string, params: unknown[] = []) => db.query(sql, params);

  const existing = Number((await q("SELECT count(*)::int AS n FROM users")).rows[0].n);
  if (existing > 0 && !reset) {
    console.log(`Database already has ${existing} users. Re-run with --reset to wipe and reseed.`);
    await db.end();
    return;
  }

  await q("BEGIN");
  await q(`TRUNCATE audit_logs, notifications, risk_flags, student_alert_state, login_attempts, claim_attachments,
           leave_claims, session_co_teachers, attendance_records, attendance_sessions, timetable_slots,
           enrollments, subjects, batches, academic_terms, guardian_links, users RESTART IDENTITY CASCADE`);

  // ---- calendar: the 18 working days (Mon–Sat) before today, IST
  const today = istNow().date;
  const days: string[] = [];
  for (let d = addDays(today, -1); days.length < 18; d = addDays(d, -1)) if (dayOfWeek(d) <= 6) days.unshift(d);

  const hash = await bcrypt.hash(PASSWORD, 10);
  const insUser = async (reg: string, name: string, role: string, extra: Record<string, unknown> = {}) =>
    (
      await q(
        `INSERT INTO users (register_number, full_name, role, email, phone, guardian_phone, department, can_substitute, password_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [reg, name, role, extra.email ?? null, extra.phone ?? null, extra.guardian ?? null, extra.dept ?? null, extra.sub ?? false, hash],
      )
    ).rows[0].id as string;

  const admin = await insUser("ADM001", "Ananya Rao", "ADMIN", { email: "coordinator@bornfoundation.example", phone: "9800000001", dept: "Skill Development" });
  const f1 = await insUser("FAC001", "Meera Krishnan", "FACULTY", { email: "meera@bornfoundation.example", phone: "9800000011", dept: "Skill Development", sub: true });
  const f2 = await insUser("FAC002", "Rahul Verma", "FACULTY", { email: "rahul@bornfoundation.example", phone: "9800000012", dept: "Skill Development", sub: true });
  const f3 = await insUser("FAC003", "Fatima Sheikh", "FACULTY", { email: "fatima@bornfoundation.example", phone: "9800000013", dept: "Skill Development", sub: false });

  const students: string[] = [];
  for (let i = 0; i < 20; i++) {
    const reg = `BF26SD${String(i + 1).padStart(3, "0")}`;
    students.push(await insUser(reg, STUDENT_NAMES[i], "STUDENT", { guardian: `98450${String(10000 + i).slice(-5)}` }));
  }
  const p3 = await insUser("PAR003", "Suresh Nair", "PARENT", { phone: "9845010002" });
  const p4 = await insUser("PAR004", "Lalitha Reddy", "PARENT", { phone: "9845010003" });
  await q("INSERT INTO guardian_links (parent_id, student_id, relation) VALUES ($1,$2,'Father'), ($3,$4,'Mother')", [p3, students[2], p4, students[3]]);

  // ---- academics
  const term = (
    await q("INSERT INTO academic_terms (name, start_date, end_date, is_current) VALUES ($1,$2,$3,true) RETURNING id", [
      "Winter Term 2026-27",
      days[0],
      addDays(today, 120),
    ])
  ).rows[0].id;
  const batch = (await q("INSERT INTO batches (name, program, term_id) VALUES ('Skill Development - Batch A', 'Skill Development', $1) RETURNING id", [term])).rows[0].id;
  const subjDefs = [
    ["SD-ENG", "Spoken English", f1],
    ["SD-LIF", "Life Skills", f1],
    ["SD-MAT", "Foundational Mathematics", f2],
    ["SD-SCI", "Applied Science", f2],
    ["SD-DIG", "Digital Literacy", f3],
    ["SD-VOC", "Vocational Workshop", f3],
  ] as const;
  const subjects: { id: string; faculty: string; code: string }[] = [];
  for (const [code, name, fac] of subjDefs) {
    const id = (await q("INSERT INTO subjects (code, name, batch_id, credits, faculty_id) VALUES ($1,$2,$3,2,$4) RETURNING id", [code, name, batch, fac])).rows[0].id;
    subjects.push({ id, faculty: fac, code });
  }
  for (const s of students) await q("INSERT INTO enrollments (student_id, batch_id) VALUES ($1,$2)", [s, batch]);

  // Timetable: subject = (day + period) mod 6 → every subject 6×/week, every faculty 12×/week, every day.
  const slotSubject = (dow: number, p: number) => subjects[(dow - 1 + p - 1) % 6];
  for (let dow = 1; dow <= 6; dow++) {
    for (const per of PERIODS) {
      const s = slotSubject(dow, per.p);
      await q(
        `INSERT INTO timetable_slots (batch_id, subject_id, faculty_id, day_of_week, period_number, session_type, start_time, end_time)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [batch, s.id, s.faculty, dow, per.p, per.p <= 4 ? "FORENOON" : "AFTERNOON", per.start, per.end],
      );
    }
  }

  // ---- sessions (yesterday's period 6 deliberately left pending)
  type Sess = { id: string; dayIdx: number; date: string; p: number };
  const sessions: Sess[] = [];
  for (let di = 0; di < days.length; di++) {
    const date = days[di];
    for (const per of PERIODS) {
      if (di === days.length - 1 && per.p === 6) continue;
      const s = slotSubject(dayOfWeek(date), per.p);
      let conductor = s.faculty;
      let mode = "AUTOMATIC";
      if (di === 10 && per.p === 1 && s.faculty !== f2) {
        conductor = f2; // substitute class
        mode = "SUBSTITUTE";
      } else if (di === 7 && per.p === 3) {
        mode = "MANUAL";
      }
      const id = (
        await q(
          `INSERT INTO attendance_sessions (batch_id, subject_id, conducted_by_faculty_id, scheduled_faculty_id, is_substitute,
             entry_mode, session_date, period_number, session_type, submitted_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [batch, s.id, conductor, s.faculty, mode === "SUBSTITUTE", mode, date, per.p, per.p <= 4 ? "FORENOON" : "AFTERNOON", `${date}T${per.end}:00+05:30`],
        )
      ).rows[0].id;
      if (di === 5 && per.p === 2) await q("INSERT INTO session_co_teachers (session_id, faculty_id) VALUES ($1,$2)", [id, s.faculty === f3 ? f1 : f3]);
      sessions.push({ id, dayIdx: di, date, p: per.p });
    }
  }
  const N = sessions.length;
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  // ---- absence plans
  type Plan = { fullDays: number[]; present?: number };
  const plans: Plan[] = students.map(() => ({ fullDays: [], present: N - Math.round(N * rand() * 0.12) }));
  plans[0] = { fullDays: [], present: N - 4 }; // 96%
  plans[1] = { fullDays: [], present: Math.ceil((85 * N) / 100) }; // borderline 85%
  plans[2] = { fullDays: [14, 15], present: Math.round(N * 0.785) }; // 78% + pending claim for days 14–15
  plans[3] = { fullDays: [3, 9], present: Math.round(N * 0.682) }; // 68%
  plans[4] = { fullDays: range(3, 17) }; // 14+ consecutive class days absent
  plans[7] = { fullDays: [6], present: N - 9 }; // approved co-curricular on day 6
  plans[9] = { fullDays: [12], present: N - 10 }; // faculty-verified claim for day 12
  plans[11] = { fullDays: [], present: Math.round(N * 0.813) }; // warning ~81%
  plans[16] = { fullDays: [], present: Math.round(N * 0.804) }; // warning ~80%

  const absentByStudent: Set<string>[] = plans.map((plan) => {
    const abs = new Set(sessions.filter((s) => plan.fullDays.includes(s.dayIdx)).map((s) => s.id));
    if (plan.present !== undefined) {
      const need = N - plan.present - abs.size;
      const pool = sessions.filter((s) => !plan.fullDays.includes(s.dayIdx)).map((s) => s.id);
      for (const id of pick(pool, Math.max(0, need))) abs.add(id);
    }
    return abs;
  });

  for (const s of sessions) {
    const statuses = students.map((_, i) => (absentByStudent[i].has(s.id) ? "ABSENT" : "PRESENT"));
    await q(
      `INSERT INTO attendance_records (session_id, student_id, status)
       SELECT $1, u, st::attendance_status FROM unnest($2::uuid[], $3::text[]) AS x(u, st)`,
      [s.id, students, statuses],
    );
  }

  // ---- claims
  const claim = async (student: string, type: string, start: string, end: string, reason: string, status: string, submittedAt: string, extra: Record<string, unknown> = {}) =>
    (
      await q(
        `INSERT INTO leave_claims (student_id, claim_type, start_date, end_date, reason, status, submitted_at, periods_engaged,
           faculty_verified_by, faculty_verified_at, faculty_remarks, admin_remarks, decided_by, decided_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [
          student, type, start, end, reason, status, submittedAt,
          extra.periods ?? null, extra.verifiedBy ?? null, extra.verifiedBy ? submittedAt : null, extra.facultyRemarks ?? null,
          extra.adminRemarks ?? null, extra.decidedBy ?? null, extra.decidedBy ? submittedAt : null,
        ],
      )
    ).rows[0].id as string;

  const sessionsOn = (di: number) => sessions.filter((s) => s.dayIdx === di).length;

  const c3 = await claim(students[2], "MEDICAL", days[14], days[15], "Viral fever with doctor-advised bed rest for two days.", "PENDING", `${days[16]}T18:00:00+05:30`);
  // Attach a small plain PDF "medical certificate" to demonstrate secure attachments.
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([420, 220]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText("Medical Certificate (demo)", { x: 30, y: 170, size: 16, font });
  page.drawText(`Patient: ${STUDENT_NAMES[2]} - advised rest ${days[14]} to ${days[15]}`, { x: 30, y: 130, size: 10, font });
  const bytes = Buffer.from(await pdf.save());
  await q(
    "INSERT INTO claim_attachments (claim_id, file_name, mime_type, size_bytes, sha256, data) VALUES ($1,'medical-certificate.pdf','application/pdf',$2,$3,$4)",
    [c3, bytes.length, createHash("sha256").update(bytes).digest("hex"), bytes],
  );
  await q("UPDATE leave_claims SET attachment_url = $2 WHERE id = $1", [c3, `/api/claims/${c3}/attachment`]);

  await claim(students[7], "CO_CURRICULAR", days[6], days[6], "Represented Born Foundation at the inter-NGO science fair.", "APPROVED", `${days[8]}T17:00:00+05:30`, {
    periods: sessionsOn(6), verifiedBy: f2, facultyRemarks: "Verified with event letter.", adminRemarks: "Approved — event participation confirmed.", decidedBy: admin,
  });
  await claim(students[9], "CO_CURRICULAR", days[12], days[12], "District-level football tournament selection trials.", "FACULTY_VERIFIED", `${days[14]}T16:30:00+05:30`, {
    periods: sessionsOn(12), verifiedBy: f2, facultyRemarks: "All 6 periods engaged on that day.",
  });
  await claim(students[11], "PERSONAL", days[4], days[4], "Family function out of town, could not attend classes.", "REJECTED", `${days[6]}T12:00:00+05:30`, {
    verifiedBy: f1, periods: 2, facultyRemarks: "Only 2 periods missed that day.", adminRemarks: "Personal functions are not eligible for attendance condonation.", decidedBy: admin,
  });

  await q("INSERT INTO audit_logs (actor_id, action, entity_type, metadata_json) VALUES ($1, 'SEED', 'database', $2::jsonb)", [
    admin,
    JSON.stringify({ sessions: N, students: students.length, from: days[0], to: days[days.length - 1] }),
  ]);
  await q("COMMIT");

  // ---- verification printout (same calc module the app uses)
  console.log(`Seeded ${N} sessions over ${days[0]} → ${days[days.length - 1]} (today IST ${today}).`);
  console.log("REG         NAME                 PRESENT/CONDUCTED  ACTUAL   BAND      MARKS");
  for (let i = 0; i < 20; i++) {
    const c = emptyCounts();
    for (const s of sessions) addMark(c, absentByStudent[i].has(s.id) ? (i === 7 && s.dayIdx === 6 ? "L" : "A") : "P");
    const v = summarize(c);
    console.log(
      `BF26SD${String(i + 1).padStart(3, "0")}  ${STUDENT_NAMES[i].padEnd(20)} ${String(c.present).padStart(3)}/${N}  ${"".padEnd(10)} ${v.actualPct.padStart(6)}  ${v.band.padEnd(9)} ${v.marks}`,
    );
  }
  console.log(`\nLogin with any register number above, FAC001–FAC003, ADM001, PAR003/PAR004 — password: ${process.env.SEED_PASSWORD ? "(SEED_PASSWORD)" : PASSWORD}`);
  await db.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
