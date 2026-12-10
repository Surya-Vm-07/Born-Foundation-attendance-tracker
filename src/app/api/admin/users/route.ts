import bcrypt from "bcryptjs";
import { handler, readJson, badRequest } from "@/lib/api";
import { withRls } from "@/lib/db";
import { createUserSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";

export const POST = handler({ roles: ["ADMIN"] }, async ({ req, session }) => {
  const u = createUserSchema.parse(await readJson(req));
  if (u.role === "STUDENT" && !u.batchId) throw badRequest("Choose a batch for the student.");
  const hash = await bcrypt.hash(u.password, 12);
  return withRls(session.actor, async (db) => {
    const row = await db.one<{ id: string }>(
      `INSERT INTO users (register_number, full_name, role, email, phone, guardian_phone, department, can_substitute, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [u.registerNumber, u.fullName, u.role, u.email ?? null, u.phone ?? null, u.guardianPhone ?? null, u.department || null, u.role === "FACULTY" && u.canSubstitute, hash],
    );
    if (u.role === "STUDENT" && u.batchId) {
      await db.exec("INSERT INTO enrollments (student_id, batch_id) VALUES ($1, $2)", [row.id, u.batchId]);
    }
    await audit(db, session.userId, "USER_CREATE", "user", row.id, { registerNumber: u.registerNumber, role: u.role, batchId: u.batchId ?? null });
    return { ok: true, id: row.id };
  });
});
