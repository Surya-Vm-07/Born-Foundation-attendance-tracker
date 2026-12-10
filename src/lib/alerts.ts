import "server-only";
import { createHmac } from "node:crypto";
import { after } from "next/server";
import { withRls, SYSTEM_ACTOR, type Db } from "@/lib/db";
import { studentAggregates, absenceStreaks } from "@/lib/data/aggregate";
import { ABSENCE_FLAG_DAYS, type Band } from "@/lib/attendance/calc";
import { audit } from "@/lib/audit";

const RANK: Record<Band, number> = { NO_DATA: 3, SAFE: 2, WARNING: 1, CRITICAL: 0 };

/**
 * Shortage alert engine. For each student, compare the current effective band
 * with the last band we recorded. A DOWNWARD crossing of 85% or 75% queues one
 * guardian alert; recovering resets the state so a later drop alerts again.
 */
export async function evaluateShortageAlerts(studentIds?: string[]): Promise<number> {
  const queued = await withRls(SYSTEM_ACTOR, async (db) => {
    const aggs = await studentAggregates(db, { studentIds });
    if (aggs.length === 0) return 0;
    const state = await db.many<{ student_id: string; last_band: Band }>(
      "SELECT student_id, last_band FROM student_alert_state WHERE student_id = ANY($1::uuid[])",
      [aggs.map((a) => a.studentId)],
    );
    const last = new Map(state.map((s) => [s.student_id, s.last_band]));
    let n = 0;
    for (const a of aggs) {
      const now = a.summary.band;
      const prev = last.get(a.studentId) ?? "SAFE"; // first observation: alert if already short
      if (RANK[now] < RANK[prev] && (now === "WARNING" || now === "CRITICAL")) {
        const kind = now === "CRITICAL" ? "SHORTAGE_75" : "SHORTAGE_85";
        const threshold = now === "CRITICAL" ? 75 : 85;
        await db.exec("INSERT INTO notifications (student_id, kind, payload) VALUES ($1, $2, $3::jsonb)", [
          a.studentId,
          kind,
          JSON.stringify({
            registerNumber: a.registerNumber,
            studentName: a.fullName,
            batch: a.batchName,
            guardianPhone: a.guardianPhone,
            attendance: a.summary.effectivePct,
            threshold,
            message: `Born Foundation: ${a.fullName} (${a.registerNumber}) attendance is ${a.summary.effectivePct}, below ${threshold}%. Please contact the program coordinator.`,
          }),
        ]);
        n++;
      }
      await db.exec(
        `INSERT INTO student_alert_state (student_id, last_band) VALUES ($1, $2)
         ON CONFLICT (student_id) DO UPDATE SET last_band = EXCLUDED.last_band, updated_at = now()`,
        [a.studentId, now],
      );
    }
    return n;
  });
  if (queued > 0) await dispatchQueued();
  return queued;
}

/** Background 14-day consecutive absence scan (cron + admin "Run scan now"). */
export async function runRiskScan(actorId: string | null): Promise<{ flagged: number; newlyFlagged: number }> {
  const result = await withRls(SYSTEM_ACTOR, async (db) => {
    const streaks = await absenceStreaks(db);
    const existing = new Set(
      (await db.many<{ student_id: string }>("SELECT student_id FROM risk_flags")).map((r) => r.student_id),
    );
    const flagged: string[] = [];
    let newly = 0;
    for (const [studentId, s] of streaks) {
      if (s.streak >= ABSENCE_FLAG_DAYS && s.since && s.last) {
        flagged.push(studentId);
        await db.exec(
          `INSERT INTO risk_flags (student_id, streak_days, since_date, last_absent) VALUES ($1, $2, $3, $4)
           ON CONFLICT (student_id) DO UPDATE SET streak_days = EXCLUDED.streak_days, since_date = EXCLUDED.since_date,
             last_absent = EXCLUDED.last_absent, detected_at = now()`,
          [studentId, s.streak, s.since, s.last],
        );
        if (!existing.has(studentId)) {
          newly++;
          await queueAbsenceAlert(db, studentId, s.streak, s.since);
        }
      }
    }
    await db.exec("DELETE FROM risk_flags WHERE NOT (student_id = ANY($1::uuid[]))", [flagged]);
    await audit(db, actorId, "RISK_SCAN", "risk_flags", null, { flagged: flagged.length, newlyFlagged: newly });
    return { flagged: flagged.length, newlyFlagged: newly };
  });
  await evaluateShortageAlerts();
  await dispatchQueued();
  return result;
}

async function queueAbsenceAlert(db: Db, studentId: string, streak: number, since: string) {
  const u = await db.one<{ register_number: string; full_name: string; guardian_phone: string | null }>(
    "SELECT register_number, full_name, guardian_phone FROM users WHERE id = $1",
    [studentId],
  );
  await db.exec("INSERT INTO notifications (student_id, kind, payload) VALUES ($1, 'ABSENT_14_DAYS', $2::jsonb)", [
    studentId,
    JSON.stringify({
      registerNumber: u.register_number,
      studentName: u.full_name,
      guardianPhone: u.guardian_phone,
      streakDays: streak,
      since,
      message: `Born Foundation: ${u.full_name} (${u.register_number}) has been absent for ${streak} consecutive class days since ${since}. Please contact us.`,
    }),
  ]);
}

/**
 * Deliver queued alerts to ALERT_WEBHOOK_URL (an SMS/WhatsApp/email gateway or
 * automation tool). Body is HMAC-SHA256 signed with ALERT_WEBHOOK_SECRET in
 * the `X-Born-Signature` header. With no URL configured, alerts are marked
 * SKIPPED but stay visible on the admin dashboard.
 */
export async function dispatchQueued(): Promise<void> {
  const url = process.env.ALERT_WEBHOOK_URL;
  const secret = process.env.ALERT_WEBHOOK_SECRET ?? "";
  const items = await withRls(SYSTEM_ACTOR, (db) =>
    db.many<{ id: number; kind: string; payload: unknown; student_id: string }>(
      "SELECT id, kind, payload, student_id FROM notifications WHERE status = 'QUEUED' AND attempts < 5 ORDER BY id LIMIT 50",
    ),
  );
  for (const n of items) {
    let status: "SENT" | "FAILED" | "SKIPPED" = "SKIPPED";
    let error: string | null = null;
    if (url) {
      const body = JSON.stringify({ id: n.id, kind: n.kind, studentId: n.student_id, ...(n.payload as object) });
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-born-signature": createHmac("sha256", secret).update(body).digest("hex"),
          },
          body,
          signal: AbortSignal.timeout(5000),
        });
        status = res.ok ? "SENT" : "FAILED";
        if (!res.ok) error = `HTTP ${res.status}`;
      } catch (e) {
        status = "FAILED";
        error = e instanceof Error ? e.message.slice(0, 200) : "error";
      }
    }
    await withRls(SYSTEM_ACTOR, (db) =>
      db.exec(
        `UPDATE notifications SET status = CASE WHEN $2 = 'FAILED' AND attempts + 1 < 5 THEN 'QUEUED' ELSE $2 END,
                attempts = attempts + 1, last_error = $3, sent_at = CASE WHEN $2 = 'SENT' THEN now() ELSE sent_at END
          WHERE id = $1`,
        [n.id, status, error],
      ),
    );
  }
}

/**
 * Runs after the response is sent (next/server `after`, which keeps serverless
 * functions alive until it finishes), so a slow or failing gateway never delays
 * or fails an attendance submit.
 */
export function afterAttendanceChange(studentIds: string[]): void {
  if (studentIds.length === 0) return;
  after(async () => {
    try {
      await evaluateShortageAlerts(studentIds);
    } catch (e) {
      console.error("[alerts] evaluation failed", e);
    }
  });
}
