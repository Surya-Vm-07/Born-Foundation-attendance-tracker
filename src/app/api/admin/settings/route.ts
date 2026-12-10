import { handler, readJson } from "@/lib/api";
import { withRls } from "@/lib/db";
import { settingsSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";

export const PUT = handler({ roles: ["ADMIN"] }, async ({ req, session }) => {
  const s = settingsSchema.parse(await readJson(req));
  return withRls(session.actor, async (db) => {
    await db.exec("UPDATE app_settings SET value = $1, updated_at = now() WHERE key = 'attendance_edit_window_hours'", [String(s.attendanceEditWindowHours)]);
    await db.exec("UPDATE app_settings SET value = $1, updated_at = now() WHERE key = 'pending_lookback_days'", [String(s.pendingLookbackDays)]);
    await audit(db, session.userId, "SETTINGS_UPDATE", "app_settings", null, s);
    return { ok: true };
  });
});
