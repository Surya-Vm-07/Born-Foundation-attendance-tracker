import { handler, notFound } from "@/lib/api";
import { withRls } from "@/lib/db";
import { uuid } from "@/lib/validation";

/** Serves a claim attachment only to the owner, their guardian, or staff (enforced by RLS). */
export const GET = handler({ roles: ["ADMIN", "FACULTY", "STUDENT", "PARENT"] }, async ({ session, params }) => {
  const id = uuid.parse(params.id);
  const file = await withRls(session.actor, (db) =>
    db.maybe<{ file_name: string; mime_type: string; data: Buffer }>("SELECT file_name, mime_type, data FROM claim_attachments WHERE claim_id = $1", [id]),
  );
  if (!file) throw notFound("Attachment not found.");
  return new Response(new Uint8Array(file.data), {
    headers: {
      "content-type": file.mime_type,
      "content-disposition": `attachment; filename="${file.file_name}"`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
    },
  });
});
