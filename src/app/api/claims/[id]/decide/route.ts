import { handler, readJson, notFound, conflict } from "@/lib/api";
import { withRls } from "@/lib/db";
import { decideClaimSchema, uuid } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { afterAttendanceChange } from "@/lib/alerts";

/**
 * Step 3: coordinator approves or rejects. Approval needs faculty verification first.
 * Approval does NOT touch attendance_records — effective % is derived at read time.
 */
export const POST = handler({ roles: ["ADMIN"] }, async ({ req, session, params }) => {
  const id = uuid.parse(params.id);
  const { decision, remarks } = decideClaimSchema.parse(await readJson(req));
  const studentId = await withRls(session.actor, async (db) => {
    const c = await db.maybe<{ status: string; student_id: string }>("SELECT status, student_id FROM leave_claims WHERE id = $1", [id]);
    if (!c) throw notFound("Claim not found.");
    if (c.status === "APPROVED" || c.status === "REJECTED") throw conflict("This claim has already been decided.");
    if (decision === "APPROVE" && c.status !== "FACULTY_VERIFIED") {
      throw conflict("A claim must be verified by the concerned faculty before it can be approved.");
    }
    const n = await db.exec(
      `UPDATE leave_claims SET status = $2, admin_remarks = $3, decided_by = $4, decided_at = now()
        WHERE id = $1 AND status = $5`,
      [id, decision === "APPROVE" ? "APPROVED" : "REJECTED", remarks, session.userId, c.status],
    );
    if (n !== 1) throw conflict("This claim changed while you were reviewing it. Refresh and try again.");
    await audit(db, session.userId, decision === "APPROVE" ? "CLAIM_APPROVE" : "CLAIM_REJECT", "leave_claim", id, { remarks, previousStatus: c.status });
    return c.student_id;
  });
  if (decision === "APPROVE") afterAttendanceChange([studentId]);
  return { ok: true };
});
