import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { facultyTimetable } from "@/lib/data/faculty";
import { istNow } from "@/lib/time";
import { PageHeader, EmptyState } from "@/components/ui/primitives";
import { TimetableGrid } from "@/components/app/timetable-grid";

export const metadata = { title: "My timetable" };

export default async function FacultyTimetable() {
  const s = await requireRole("FACULTY", "ADMIN");
  const slots = await withRls(s.actor, (db) => facultyTimetable(db, s.userId));
  return (
    <div>
      <PageHeader title="My timetable" description="Monday–Saturday. Tap a period to see the students assigned to it." />
      {slots.length === 0 ? <EmptyState title="No classes assigned">The coordinator has not assigned you to the timetable yet.</EmptyState> : <TimetableGrid slots={slots} highlightToday={istNow().dayOfWeek} />}
    </div>
  );
}
