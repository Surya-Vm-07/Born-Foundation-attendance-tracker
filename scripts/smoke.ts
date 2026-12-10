/**
 * End-to-end verification against a running server + freshly seeded database.
 *   npm run db:reset && npm run build && npm start   (in another terminal)
 *   npm run smoke
 * Exercises RBAC, IDOR, CSRF, idempotency, edit-window locking, claim rules,
 * upload sanitisation, audit logging, alerts and the 14-day flag over real HTTP.
 * Uses DATABASE_OWNER_URL only to look up ids and to age a record for the lock test.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { addDays, dayOfWeek, istNow } from "../src/lib/time";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const PW = process.env.SEED_PASSWORD ?? "BornDemo@2026";
let failures = 0;
let passes = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passes++;
    console.log(`  ✔ ${name}`);
  } else {
    failures++;
    console.log(`  ✘ ${name}`, detail ?? "");
  }
}

class Agent {
  cookie = "";
  constructor(public label: string) {}
  async req(path: string, init: RequestInit & { json?: unknown; origin?: string | null } = {}) {
    const { json, origin, ...rest } = init;
    const headers: Record<string, string> = { ...(rest.headers as Record<string, string>) };
    if (this.cookie) headers.cookie = this.cookie;
    if (json !== undefined) headers["content-type"] = "application/json";
    if (origin !== null && rest.method && rest.method !== "GET") headers.origin = origin ?? BASE;
    const res = await fetch(BASE + path, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body, redirect: "manual" });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    return res;
  }
  async login(id: string, password = PW) {
    const r = await this.req("/api/auth/login", { method: "POST", json: { identifier: id, password } });
    return r.status;
  }
}

async function body(r: Response) {
  const t = await r.text();
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

async function main() {
  const db = new Client({ connectionString: process.env.DATABASE_OWNER_URL });
  await db.connect();
  const id = async (reg: string) => (await db.query("SELECT id FROM users WHERE register_number = $1", [reg])).rows[0].id as string;
  const [S1, S2, S3, S4, S5] = [await id("BF26SD001"), await id("BF26SD002"), await id("BF26SD003"), await id("BF26SD004"), await id("BF26SD005")];
  const today = istNow().date;
  let yesterday = addDays(today, -1);
  while (dayOfWeek(yesterday) === 7) yesterday = addDays(yesterday, -1);

  console.log("\n[auth]");
  const anon = new Agent("anon");
  check("wrong password → 401", (await anon.login("BF26SD001", "nope-nope-1")) === 401);
  check("unknown user → 401 (same message)", (await anon.login("ZZZ999", "whatever1234")) === 401);
  check("protected page without session → redirect to /login", (await anon.req("/student")).headers.get("location")?.includes("/login") === true);
  check("API without session → 401", (await anon.req("/api/attendance/options")).status === 401);
  const csrf = new Agent("csrf");
  check("login without Origin header → 403 (CSRF)", (await csrf.req("/api/auth/login", { method: "POST", json: { identifier: "BF26SD001", password: PW }, origin: null })).status === 403);
  check("login with foreign Origin → 403 (CSRF)", (await csrf.req("/api/auth/login", { method: "POST", json: { identifier: "BF26SD001", password: PW }, origin: "https://evil.example" })).status === 403);

  console.log("\n[student RBAC + IDOR]");
  const s1 = new Agent("S1");
  check("student login", (await s1.login("bf26sd001")) === 200);
  check("student dashboard 200", (await s1.req("/student")).status === 200);
  check("student → /admin redirected to own home", (await s1.req("/admin")).headers.get("location")?.endsWith("/student") === true);
  check("student → faculty API 403", (await s1.req("/api/attendance/roster?batchId=" + randomUUID())).status === 403);
  const own = await s1.req(`/api/reports/student/${S1}/pdf`);
  const pdfBytes = new Uint8Array(await own.arrayBuffer());
  check("own PDF report 200 + %PDF", own.status === 200 && String.fromCharCode(...pdfBytes.slice(0, 5)) === "%PDF-");
  check("IDOR: another student's PDF → 404", (await s1.req(`/api/reports/student/${S2}/pdf`)).status === 404);
  check("IDOR: another student's CSV → 404", (await s1.req(`/api/reports/student/${S2}/csv`)).status === 404);
  check("student cannot verify claims → 403", (await s1.req(`/api/claims/${randomUUID()}/verify`, { method: "POST", json: { periodsEngaged: 1 } })).status === 403);
  check("student cannot call admin API → 403", (await s1.req(`/api/admin/users/${S1}`, { method: "PATCH", json: { isActive: true } })).status === 403);
  check("mutating API with foreign Origin → 403", (await s1.req("/api/claims", { method: "POST", origin: "https://evil.example" })).status === 403);

  console.log("\n[parent scope]");
  const p3 = new Agent("PAR003");
  check("parent login", (await p3.login("PAR003")) === 200);
  check("linked ward PDF 200", (await p3.req(`/api/reports/student/${S3}/pdf`)).status === 200);
  check("IDOR: unlinked student PDF → 404", (await p3.req(`/api/reports/student/${S4}/pdf`)).status === 404);
  const pPage = (await (await p3.req(`/parent?student=${S4}`)).text()) as string;
  check("?student=<unlinked id> falls back to own ward only", pPage.includes("Karthik Nair") && !pPage.includes("Sneha Reddy"));

  console.log("\n[attendance submission]");
  const slot = (
    await db.query(
      `SELECT t.batch_id, t.subject_id, u.register_number AS fac FROM timetable_slots t JOIN users u ON u.id = t.faculty_id
        WHERE t.day_of_week = $1 AND t.period_number = 6`,
      [dayOfWeek(yesterday)],
    )
  ).rows[0];
  const fac = new Agent(slot.fac);
  check(`faculty ${slot.fac} login`, (await fac.login(slot.fac)) === 200);
  const pend = await body(await fac.req("/api/attendance/pending"));
  check("pending queue lists yesterday's P6", pend.items?.some((i: { date: string; period: number }) => i.date === yesterday && i.period === 6), pend);
  const reqId = randomUUID();
  const payload = { mode: "MANUAL", date: yesterday, batchId: slot.batch_id, subjectId: slot.subject_id, periods: [6], absentStudentIds: [S1, S2, S5], coTeacherIds: [], clientRequestId: reqId };
  const sub1 = await fac.req("/api/attendance/sessions", { method: "POST", json: payload });
  const sub1b = await body(sub1);
  check("manual submit → 200", sub1.status === 200, sub1b);
  const replay = await body(await fac.req("/api/attendance/sessions", { method: "POST", json: payload }));
  check("same clientRequestId replayed, not duplicated", replay.replayed === true && replay.sessionIds?.[0] === sub1b.sessionIds?.[0], replay);
  const dup = await fac.req("/api/attendance/sessions", { method: "POST", json: { ...payload, clientRequestId: randomUUID() } });
  check("duplicate (batch,subject,date,period) → 409", dup.status === 409, await body(dup));
  const n = (await db.query("SELECT count(*)::int AS n FROM attendance_sessions WHERE batch_id = $1 AND session_date = $2 AND period_number = 6", [slot.batch_id, yesterday])).rows[0].n;
  check("exactly one session row exists", n === 1);
  const pend2 = await body(await fac.req("/api/attendance/pending"));
  check("pending item cleared", !pend2.items?.some((i: { date: string; period: number }) => i.date === yesterday && i.period === 6));
  const audits = (await db.query("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'ATTENDANCE_SUBMIT' AND entity_id = $1", [sub1b.sessionIds[0]])).rows[0].n;
  check("ATTENDANCE_SUBMIT audited", audits === 1);

  check("future date → 400", (await fac.req("/api/attendance/sessions", { method: "POST", json: { ...payload, date: addDays(today, 1), clientRequestId: randomUUID() } })).status === 400);
  let sunday = today;
  while (dayOfWeek(sunday) !== 7) sunday = addDays(sunday, -1);
  check("Sunday → 400", (await fac.req("/api/attendance/sessions", { method: "POST", json: { ...payload, date: sunday, clientRequestId: randomUUID() } })).status === 400);
  check("absent id not in roster → 400", (await fac.req("/api/attendance/sessions", { method: "POST", json: { ...payload, periods: [5], absentStudentIds: [randomUUID()], clientRequestId: randomUUID() } })).status === 400);
  // A period owned by a different teacher (or subject) must be refused in Manual mode.
  const other = (
    await db.query(
      `SELECT t.period_number FROM timetable_slots t JOIN users u ON u.id = t.faculty_id
        WHERE t.day_of_week = $1 AND u.register_number <> $2 ORDER BY t.period_number LIMIT 1`,
      [dayOfWeek(yesterday), slot.fac],
    )
  ).rows[0];
  check(
    "someone else's period in Manual mode → 400/403",
    [400, 403].includes((await fac.req("/api/attendance/sessions", { method: "POST", json: { ...payload, periods: [other.period_number], clientRequestId: randomUUID() } })).status),
  );

  console.log("\n[edit window + audit]");
  const sid = sub1b.sessionIds[0];
  const edit = await fac.req(`/api/attendance/sessions/${sid}`, { method: "PATCH", json: { absentStudentIds: [S2, S5], reason: "S1 arrived late, marked by mistake" } });
  const editB = await body(edit);
  check("edit inside window → 200, 1 change", edit.status === 200 && editB.changed === 1, editB);
  const ea = (await db.query("SELECT metadata_json FROM audit_logs WHERE action = 'ATTENDANCE_EDIT' AND entity_id = $1", [sid])).rows[0];
  check("ATTENDANCE_EDIT audited with before/after + reason", ea?.metadata_json?.changes?.[0]?.from === "ABSENT" && ea?.metadata_json?.changes?.[0]?.to === "PRESENT" && !!ea?.metadata_json?.reason);
  const otherFacReg = (await db.query("SELECT register_number FROM users WHERE role = 'FACULTY' AND register_number <> $1 LIMIT 1", [slot.fac])).rows[0].register_number;
  const fac2 = new Agent(otherFacReg);
  await fac2.login(otherFacReg);
  check("other faculty cannot edit the session → 403", (await fac2.req(`/api/attendance/sessions/${sid}`, { method: "PATCH", json: { absentStudentIds: [], reason: "trying to edit" } })).status === 403);
  await db.query("UPDATE attendance_sessions SET submitted_at = now() - interval '25 hours' WHERE id = $1", [sid]);
  const locked = await fac.req(`/api/attendance/sessions/${sid}`, { method: "PATCH", json: { absentStudentIds: [], reason: "late correction attempt" } });
  check("edit after 24 h window → 403 LOCKED", locked.status === 403 && (await body(locked)).code === "LOCKED");
  const admin = new Agent("ADM001");
  check("admin login", (await admin.login("ADM001")) === 200);
  check("admin override edit → 200", (await admin.req(`/api/attendance/sessions/${sid}`, { method: "PATCH", json: { absentStudentIds: [S5], reason: "Coordinator correction" } })).status === 200);

  console.log("\n[substitute permission]");
  const f3 = new Agent("FAC003");
  await f3.login("FAC003");
  const subOpts = await body(await f3.req("/api/attendance/substitute"));
  check("FAC003 (no permission) → substitute not allowed", subOpts.allowed === false);
  const f1 = new Agent("FAC001");
  await f1.login("FAC001");
  const subOpts1 = await body(await f1.req("/api/attendance/substitute"));
  check("FAC001 (permitted) → substitute options load", subOpts1.allowed === true);

  console.log("\n[claims]");
  const s4 = new Agent("S4");
  await s4.login("BF26SD004");
  const fd = (o: Record<string, string | Blob>, name?: string) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "string") f.append(k, v);
      else f.append(k, v, name);
    }
    return f;
  };
  const low = await s4.req("/api/claims", { method: "POST", body: fd({ claimType: "MEDICAL", startDate: yesterday, endDate: yesterday, reason: "Fever and doctor visit" }) });
  check("68% student blocked → 422 LOW_ATTENDANCE", low.status === 422 && (await body(low)).code === "LOW_ATTENDANCE");
  const evil = new Blob(["<html><script>alert(1)</script></html>"], { type: "application/pdf" });
  const bad = await s1.req("/api/claims", { method: "POST", body: fd({ claimType: "MEDICAL", startDate: yesterday, endDate: yesterday, reason: "Fever and doctor visit", attachment: evil }, "cert.pdf") });
  check("HTML disguised as PDF rejected → 400", bad.status === 400, await body(bad));
  const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], { type: "image/png" });
  const ok = await s1.req("/api/claims", { method: "POST", body: fd({ claimType: "MEDICAL", startDate: yesterday, endDate: yesterday, reason: "Fever and doctor visit", attachment: png }, "../../x.png") });
  const okB = await body(ok);
  check("valid claim with PNG → 200", ok.status === 200, okB);
  const stored = (await db.query("SELECT file_name, mime_type FROM claim_attachments WHERE claim_id = $1", [okB.id])).rows[0];
  check("stored file name rebuilt, mime from magic bytes", stored?.file_name === "x.png" && stored?.mime_type === "image/png", stored);
  check("overlapping claim → 409", (await s1.req("/api/claims", { method: "POST", body: fd({ claimType: "PERSONAL", startDate: yesterday, endDate: yesterday, reason: "Duplicate request test" }) })).status === 409);
  const late = await s1.req("/api/claims", { method: "POST", body: fd({ claimType: "MEDICAL", startDate: addDays(today, -12), endDate: addDays(today, -10), reason: "Old illness, filed late" }) });
  check("medical claim after 3-day window → 422 DEADLINE_PASSED", late.status === 422 && (await body(late)).code === "DEADLINE_PASSED");

  const c3 = (await db.query("SELECT id FROM leave_claims WHERE student_id = $1 AND status = 'PENDING'", [S3])).rows[0].id;
  check("approve before faculty verification → 409", (await admin.req(`/api/claims/${c3}/decide`, { method: "POST", json: { decision: "APPROVE", remarks: "Looks fine" } })).status === 409);
  const s2 = new Agent("S2");
  await s2.login("BF26SD002");
  check("other student cannot download claim attachment → 404", (await s2.req(`/api/claims/${c3}/attachment`)).status === 404);
  const s3 = new Agent("S3");
  await s3.login("BF26SD003");
  const att = await s3.req(`/api/claims/${c3}/attachment`);
  check("owner downloads attachment with nosniff + attachment disposition", att.status === 200 && att.headers.get("x-content-type-options") === "nosniff" && att.headers.get("content-disposition")?.startsWith("attachment") === true);
  // Expected values are derived from the database, so the check also holds after the P6 submission above.
  const cnt = (await db.query(
    `SELECT count(*)::int AS c, count(*) FILTER (WHERE status = 'PRESENT')::int AS p FROM attendance_records WHERE student_id = $1`, [S3])).rows[0];
  const pct = (a: number, c: number) => { const t = Math.floor((a * 1000) / c); return `${Math.floor(t / 10)}.${t % 10}%`; };
  const before = (await s3.req("/student").then((r) => r.text())) as string;
  check(`S3 dashboard shows ${pct(cnt.p, cnt.c)} before approval`, before.includes(pct(cnt.p, cnt.c)));
  check("faculty verifies → 200", (await f1.req(`/api/claims/${c3}/verify`, { method: "POST", json: { periodsEngaged: 12, remarks: "Confirmed" } })).status === 200);
  check("admin approves → 200", (await admin.req(`/api/claims/${c3}/decide`, { method: "POST", json: { decision: "APPROVE", remarks: "Medical certificate verified" } })).status === 200);
  const after = (await s3.req("/student").then((r) => r.text())) as string;
  check(`S3 effective attendance recalculated to ${pct(cnt.p + 12, cnt.c)} (+12 approved periods)`, after.includes(pct(cnt.p + 12, cnt.c)));
  const raw = (await db.query("SELECT count(*)::int AS n FROM attendance_records WHERE student_id = $1 AND status = 'ABSENT'", [S3])).rows[0].n;
  check("raw attendance_records untouched (still 23 ABSENT)", raw === 23, raw);

  console.log("\n[risk + alerts]");
  check("cron without secret → 401", (await anon.req("/api/cron/risk-scan")).status === 401);
  const cron = await anon.req("/api/cron/risk-scan", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const cronB = await body(cron);
  check("cron with secret → flags ≥ 1", cron.status === 200 && cronB.flagged >= 1, cronB);
  const flag = (await db.query("SELECT streak_days FROM risk_flags WHERE student_id = $1", [S5])).rows[0];
  check("BF26SD005 flagged for 14+ consecutive days", flag?.streak_days >= 14, flag);
  const notes = (await db.query("SELECT kind FROM notifications WHERE student_id = ANY($1::uuid[])", [[S4, S5]])).rows.map((r) => r.kind);
  check("shortage/absence alerts queued for guardians", notes.includes("SHORTAGE_75") && notes.includes("ABSENT_14_DAYS"), notes);
  const dash = (await admin.req("/admin").then((r) => r.text())) as string;
  check("admin dashboard 14-day panel lists the absentee", /consecutive absence[\s\S]*Rohan Das[\s\S]*Shortage watchlist/.test(dash));

  console.log("\n[session revocation + brute force]");
  const victim = new Agent("S2b");
  await victim.login("BF26SD002");
  check("deactivate user (admin) → 200", (await admin.req(`/api/admin/users/${S2}`, { method: "PATCH", json: { isActive: false } })).status === 200);
  check("deactivated user's live session → 401 immediately", (await victim.req("/api/attendance/options")).status === 401 || (await victim.req("/student")).status !== 200);
  await admin.req(`/api/admin/users/${S2}`, { method: "PATCH", json: { isActive: true } });
  const pwUser = new Agent("S1-old");
  await pwUser.login("BF26SD001");
  const pwNew = new Agent("S1-new");
  await pwNew.login("BF26SD001");
  check("password change → 200", (await pwNew.req("/api/auth/password", { method: "POST", json: { current: PW, next: "NewSecret2027x" } })).status === 200);
  check("old session revoked after password change", (await pwUser.req("/student")).status !== 200);
  check("session that changed the password stays signed in", (await pwNew.req("/student")).status === 200);
  await db.query("UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE register_number = 'BF26SD002') WHERE register_number = 'BF26SD001'");
  const brute = new Agent("brute");
  for (let i = 0; i < 5; i++) await brute.login("BF26SD010", "wrong-password-" + i);
  check("6th attempt for same id → 429", (await brute.login("BF26SD010")) === 429);

  console.log("\n[headers]");
  const h = await anon.req("/login");
  check("CSP + frame-ancestors none", h.headers.get("content-security-policy")?.includes("frame-ancestors 'none'") === true);
  check("X-Frame-Options DENY", h.headers.get("x-frame-options") === "DENY");
  check("no X-Powered-By", !h.headers.get("x-powered-by"));

  await db.end();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
