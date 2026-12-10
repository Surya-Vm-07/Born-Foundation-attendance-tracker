import { createHash, randomUUID } from "node:crypto";
import { handler, badRequest, conflict, HttpError } from "@/lib/api";
import { withRls } from "@/lib/db";
import { claimFormSchema } from "@/lib/validation";
import { checkClaim } from "@/lib/leave/rules";
import { checkAttachment, MAX_ATTACHMENT_BYTES } from "@/lib/upload";
import { getStudentReport } from "@/lib/data/student";
import { istNow } from "@/lib/time";
import { audit } from "@/lib/audit";

/** Student submits a leave / co-curricular claim (multipart/form-data). */
export const POST = handler({ roles: ["STUDENT"] }, async ({ req, session }) => {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_ATTACHMENT_BYTES + 64 * 1024) throw new HttpError(413, "Attachment must be 2 MB or smaller.", "TOO_LARGE");
  const form = await req.formData().catch(() => {
    throw badRequest("Expected a form submission.");
  });
  const input = claimFormSchema.parse({
    claimType: form.get("claimType"),
    startDate: form.get("startDate"),
    endDate: form.get("endDate"),
    reason: form.get("reason"),
  });

  let attachment: { bytes: Buffer; mime: string; fileName: string } | null = null;
  const file = form.get("attachment");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_ATTACHMENT_BYTES) throw new HttpError(413, "Attachment must be 2 MB or smaller.", "TOO_LARGE");
    const bytes = Buffer.from(await file.arrayBuffer());
    const check = checkAttachment(bytes, file.name);
    if (!check.ok) throw badRequest(check.message);
    attachment = { bytes, mime: check.mime, fileName: check.fileName };
  }

  const today = istNow().date;
  return withRls(session.actor, async (db) => {
    const report = await getStudentReport(db, session.userId);
    if (!report?.profile.termStart) throw badRequest("You are not enrolled in a current batch.");
    const c = report.overall.counts;
    const verdict = checkClaim({
      type: input.claimType,
      startDate: input.startDate,
      endDate: input.endDate,
      today,
      termStart: report.profile.termStart,
      present: c.present,
      conducted: c.conducted,
    });
    if (!verdict.ok) throw new HttpError(422, verdict.message, verdict.code);

    const overlap = await db.maybe<{ id: string }>(
      `SELECT id FROM leave_claims WHERE student_id = $1 AND status IN ('PENDING','FACULTY_VERIFIED','APPROVED')
         AND daterange(start_date, end_date, '[]') && daterange($2::date, $3::date, '[]') LIMIT 1`,
      [session.userId, input.startDate, input.endDate],
    );
    if (overlap) throw conflict("You already have an active or approved claim covering some of these dates.");

    const id = randomUUID();
    await db.exec(
      `INSERT INTO leave_claims (id, student_id, claim_type, start_date, end_date, reason, attachment_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, session.userId, input.claimType, input.startDate, input.endDate, input.reason, attachment ? `/api/claims/${id}/attachment` : null],
    );
    if (attachment) {
      await db.exec(
        "INSERT INTO claim_attachments (claim_id, file_name, mime_type, size_bytes, sha256, data) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, attachment.fileName, attachment.mime, attachment.bytes.length, createHash("sha256").update(attachment.bytes).digest("hex"), attachment.bytes],
      );
    }
    await audit(db, session.userId, "CLAIM_SUBMIT", "leave_claim", id, {
      type: input.claimType,
      startDate: input.startDate,
      endDate: input.endDate,
      deadline: verdict.deadline,
      attachment: attachment ? { name: attachment.fileName, mime: attachment.mime, size: attachment.bytes.length } : null,
    });
    return { ok: true, id };
  });
});
