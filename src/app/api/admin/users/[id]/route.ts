import bcrypt from "bcryptjs";
import { handler, readJson, notFound, badRequest } from "@/lib/api";
import { withRls } from "@/lib/db";
import { updateUserSchema, uuid } from "@/lib/validation";
import { audit } from "@/lib/audit";

export const PATCH = handler({ roles: ["ADMIN"] }, async ({ req, session, params }) => {
  const id = uuid.parse(params.id);
  const u = updateUserSchema.parse(await readJson(req));
  if (id === session.userId && u.isActive === false) throw badRequest("You cannot deactivate your own account.");
  const sets: string[] = [];
  const vals: unknown[] = [id];
  const push = (col: string, v: unknown) => {
    vals.push(v);
    sets.push(`${col} = $${vals.length}`);
  };
  if (u.isActive !== undefined) push("is_active", u.isActive);
  if (u.canSubstitute !== undefined) push("can_substitute", u.canSubstitute);
  if (u.department !== undefined) push("department", u.department || null);
  if (u.phone !== undefined) push("phone", u.phone);
  if (u.guardianPhone !== undefined) push("guardian_phone", u.guardianPhone);
  if (u.newPassword) {
    push("password_hash", await bcrypt.hash(u.newPassword, 12));
    sets.push("password_changed_at = now()");
  }
  if (sets.length === 0) throw badRequest("Nothing to update.");
  return withRls(session.actor, async (db) => {
    const n = await db.exec(`UPDATE users SET ${sets.join(", ")} WHERE id = $1`, vals);
    if (n !== 1) throw notFound("User not found.");
    const { newPassword, ...rest } = u;
    await audit(db, session.userId, "USER_UPDATE", "user", id, { ...rest, passwordReset: !!newPassword });
    return { ok: true };
  });
});
