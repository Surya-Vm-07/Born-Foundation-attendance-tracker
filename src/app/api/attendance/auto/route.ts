import { handler } from "@/lib/api";
import { withRls } from "@/lib/db";
import { facultyDay } from "@/lib/data/faculty";
import { istNow } from "@/lib/time";
import { EARLY_ENTRY_MINUTES } from "@/lib/attendance/service";

/** Automatic mode: today's timetable for the caller, resolved from the IST clock. */
export const GET = handler({ roles: ["FACULTY", "ADMIN"] }, async ({ session }) => {
  const now = istNow();
  const slots = await withRls(session.actor, (db) => facultyDay(db, session.userId, now.date));
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const enriched = slots.map((s) => ({ ...s, open: s.state !== "SUBMITTED" && toMin(s.startTime) - EARLY_ENTRY_MINUTES <= now.minutes }));
  const current =
    enriched.find((s) => s.isCurrent && s.open) ??
    // otherwise the latest class that has started and is still pending
    [...enriched].reverse().find((s) => s.open) ??
    null;
  return { now, slots: enriched, currentSlotId: current?.slotId ?? null };
});
