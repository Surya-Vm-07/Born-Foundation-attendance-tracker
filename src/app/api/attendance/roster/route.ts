import { handler } from "@/lib/api";
import { withRls } from "@/lib/db";
import { batchRoster } from "@/lib/data/faculty";
import { uuid } from "@/lib/validation";

export const GET = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ req, session }) => {
  const batchId = uuid.parse(req.nextUrl.searchParams.get("batchId"));
  const rows = await withRls(session.actor, (db) => batchRoster(db, batchId));
  return { students: rows.map((r) => ({ id: r.id, registerNumber: r.register_number, fullName: r.full_name })) };
});
