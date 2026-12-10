import { handler, notFound } from "@/lib/api";
import { withRls } from "@/lib/db";
import { toCsv } from "@/lib/csv";
import { uuid } from "@/lib/validation";
import { addMark, effectiveMark, emptyCounts, summarize, type Counts, type RawStatus } from "@/lib/attendance/calc";

/** Staff register: one row per student × subject with effective %, band and marks. */
export const GET = handler({ roles: ["ADMIN", "FACULTY"] }, async ({ session, params }) => {
  const batchId = uuid.parse(params.id);
  const data = await withRls(session.actor, async (db) => {
    const batch = await db.maybe<{ name: string }>("SELECT name FROM batches WHERE id = $1", [batchId]);
    if (!batch) throw notFound("Batch not found.");
    const rows = await db.many<{ student_id: string; reg: string; name: string; code: string; status: RawStatus; covered: boolean }>(
      `SELECT u.id AS student_id, u.register_number AS reg, u.full_name AS name, sub.code, r.status,
              EXISTS (SELECT 1 FROM leave_claims c WHERE c.student_id = u.id AND c.status = 'APPROVED'
                       AND s.session_date BETWEEN c.start_date AND c.end_date) AS covered
         FROM attendance_records r
         JOIN attendance_sessions s ON s.id = r.session_id
         JOIN subjects sub ON sub.id = s.subject_id
         JOIN users u ON u.id = r.student_id
        WHERE s.batch_id = $1`,
      [batchId],
    );
    return { batch, rows };
  });
  const key = (a: string, b: string) => `${a}\u0000${b}`;
  const per = new Map<string, Counts>();
  const overall = new Map<string, Counts>();
  const names = new Map<string, [string, string]>();
  for (const r of data.rows) {
    const m = effectiveMark(r.status, r.covered);
    names.set(r.student_id, [r.reg, r.name]);
    const a = per.get(key(r.student_id, r.code)) ?? emptyCounts();
    addMark(a, m);
    per.set(key(r.student_id, r.code), a);
    const o = overall.get(r.student_id) ?? emptyCounts();
    addMark(o, m);
    overall.set(r.student_id, o);
  }
  const out: unknown[][] = [];
  const students = [...names.entries()].sort((x, y) => x[1][0].localeCompare(y[1][0]));
  const codes = [...new Set(data.rows.map((r) => r.code))].sort();
  for (const [id, [reg, name]] of students) {
    for (const code of [...codes, "AGGREGATE"]) {
      const c = code === "AGGREGATE" ? overall.get(id) : per.get(key(id, code));
      if (!c) continue;
      const v = summarize(c);
      out.push([reg, name, code, c.conducted, c.present, c.absent, c.leave, v.actualPct, v.effectivePct, v.band, v.marks]);
    }
  }
  const csv = toCsv(["Register No", "Name", "Subject", "Conducted", "Present", "Absent", "Leave", "Physical %", "Effective %", "Status", "Marks"], out);
  return new Response("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="register-${data.batch.name.replace(/[^A-Za-z0-9-]+/g, "-")}.csv"`,
      "cache-control": "private, no-store",
    },
  });
});
