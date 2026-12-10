import { handler, readJson, badRequest } from "@/lib/api";
import { withRls } from "@/lib/db";
import { guardianLinkSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";

export const POST = handler({ roles: ["ADMIN"] }, async ({ req, session }) => {
  const b = guardianLinkSchema.parse(await readJson(req));
  return withRls(session.actor, async (db) => {
    const parent = await db.maybe<{ id: string }>("SELECT id FROM users WHERE id = $1 AND role = 'PARENT'", [b.parentId]);
    if (!parent) throw badRequest("Selected account is not a parent/guardian.");
    const student = await db.maybe<{ id: string }>("SELECT id FROM users WHERE register_number = $1 AND role = 'STUDENT'", [b.studentRegisterNumber]);
    if (!student) throw badRequest(`No student with register number ${b.studentRegisterNumber}.`);
    await db.exec("INSERT INTO guardian_links (parent_id, student_id, relation) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [parent.id, student.id, b.relation]);
    await audit(db, session.userId, "GUARDIAN_LINK", "user", parent.id, { studentId: student.id, relation: b.relation });
    return { ok: true };
  });
});
