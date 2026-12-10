import { handler, readJson, notFound, conflict, badRequest, forbidden } from "@/lib/api";
import { withRls } from "@/lib/db";
import { uuid, verifyClaimSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";

/** Step 2: the concerned faculty member verifies the periods engaged in the claimed range. */
export const POST = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ req, session, params }) => {
  const id = uuid.parse(params.id);
  const body = verifyClaimSchema.parse(await readJson(req));
  return withRls(session.actor, async (db) => {
    const c = await db.maybe<{ status: string; student_id: string; teaches: boolean; held: number }>(
      `SELECT c.status, c.student_id, app_faculty_teaches_student(c.student_id) AS teaches,
              (SELECT count(*)::int FROM attendance_records r JOIN attendance_sessions s ON s.id = r.session_id
                WHERE r.student_id = c.student_id AND s.session_date BETWEEN c.start_date AND c.end_date) AS held
         FROM leave_claims c WHERE c.id = $1`,
      [id],
    );
    if (!c) throw notFound("Claim not found.");
    if (c.status !== "PENDING") throw conflict("This claim has already been verified or decided.");
    if (session.role === "FACULTY" && !c.teaches) throw forbidden("Only faculty who teach this student can verify the claim.");
    if (body.periodsEngaged > c.held) throw badRequest(`Only ${c.held} periods were held in this date range.`);
    const n = await db.exec(
      `UPDATE leave_claims SET status = 'FACULTY_VERIFIED', periods_engaged = $2, faculty_verified_by = $3,
              faculty_verified_at = now(), faculty_remarks = $4
        WHERE id = $1 AND status = 'PENDING'`,
      [id, body.periodsEngaged, session.userId, body.remarks || null],
    );
    if (n !== 1) throw conflict("This claim changed while you were reviewing it. Refresh and try again.");
    await audit(db, session.userId, "CLAIM_VERIFY", "leave_claim", id, { periodsEngaged: body.periodsEngaged, remarks: body.remarks ?? null });
    return { ok: true };
  });
});
