import { z } from "zod";
import { handler, readJson, badRequest } from "@/lib/api";
import { withRls } from "@/lib/db";
import { batchSchema, enrollmentSchema, subjectSchema, termSchema, uuid } from "@/lib/validation";
import { audit } from "@/lib/audit";

const body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("term"), data: termSchema }),
  z.object({ kind: z.literal("setCurrentTerm"), data: z.object({ termId: uuid }) }),
  z.object({ kind: z.literal("batch"), data: batchSchema }),
  z.object({ kind: z.literal("subject"), data: subjectSchema }),
  z.object({ kind: z.literal("enroll"), data: enrollmentSchema }),
]);

/** Terms, batches, subjects and enrolments (admin). */
export const POST = handler({ roles: ["ADMIN"] }, async ({ req, session }) => {
  const raw = (await readJson(req)) as Record<string, unknown>;
  const { kind, ...data } = raw;
  const b = body.parse({ kind, data });
  return withRls(session.actor, async (db) => {
    switch (b.kind) {
      case "term": {
        if (b.data.isCurrent) await db.exec("UPDATE academic_terms SET is_current = false WHERE is_current");
        const r = await db.one<{ id: string }>(
          "INSERT INTO academic_terms (name, start_date, end_date, is_current) VALUES ($1, $2, $3, $4) RETURNING id",
          [b.data.name, b.data.startDate, b.data.endDate, b.data.isCurrent],
        );
        await audit(db, session.userId, "TERM_CREATE", "academic_term", r.id, b.data);
        return { ok: true, id: r.id };
      }
      case "setCurrentTerm": {
        await db.exec("UPDATE academic_terms SET is_current = false WHERE is_current AND id <> $1", [b.data.termId]);
        const n = await db.exec("UPDATE academic_terms SET is_current = true WHERE id = $1", [b.data.termId]);
        if (n !== 1) throw badRequest("Term not found.");
        await audit(db, session.userId, "TERM_SET_CURRENT", "academic_term", b.data.termId);
        return { ok: true };
      }
      case "batch": {
        const r = await db.one<{ id: string }>("INSERT INTO batches (name, program, term_id) VALUES ($1, $2, $3) RETURNING id", [b.data.name, b.data.program, b.data.termId]);
        await audit(db, session.userId, "BATCH_CREATE", "batch", r.id, b.data);
        return { ok: true, id: r.id };
      }
      case "subject": {
        if (b.data.facultyId) {
          const f = await db.maybe("SELECT 1 FROM users WHERE id = $1 AND role = 'FACULTY'", [b.data.facultyId]);
          if (!f) throw badRequest("Selected faculty member not found.");
        }
        const r = await db.one<{ id: string }>(
          "INSERT INTO subjects (code, name, batch_id, credits, faculty_id) VALUES ($1, $2, $3, $4, $5) RETURNING id",
          [b.data.code, b.data.name, b.data.batchId, b.data.credits, b.data.facultyId ?? null],
        );
        await audit(db, session.userId, "SUBJECT_CREATE", "subject", r.id, b.data);
        return { ok: true, id: r.id };
      }
      case "enroll": {
        const found = await db.many<{ id: string; register_number: string }>(
          "SELECT id, register_number FROM users WHERE role = 'STUDENT' AND register_number = ANY($1::text[])",
          [b.data.studentRegisterNumbers],
        );
        const missing = b.data.studentRegisterNumbers.filter((r) => !found.some((f) => f.register_number === r));
        if (missing.length) throw badRequest(`Unknown register numbers: ${missing.join(", ")}`);
        for (const f of found) {
          await db.exec("INSERT INTO enrollments (student_id, batch_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [f.id, b.data.batchId]);
        }
        await audit(db, session.userId, "ENROLLMENT_CREATE", "batch", b.data.batchId, { students: b.data.studentRegisterNumbers });
        return { ok: true, enrolled: found.length };
      }
    }
  });
});
