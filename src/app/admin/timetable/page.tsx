import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { batchTimetable } from "@/lib/data/faculty";
import { DAY_NAMES, istNow } from "@/lib/time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Field, Input, PageHeader, Select } from "@/components/ui/primitives";
import { TimetableGrid } from "@/components/app/timetable-grid";
import { JsonForm } from "@/components/app/json-form";
import { cn } from "@/lib/utils";

export const metadata = { title: "Timetable" };

const DEFAULT_TIMES: Record<number, [string, string]> = {
  1: ["09:00", "09:50"],
  2: ["09:50", "10:40"],
  3: ["11:00", "11:50"],
  4: ["11:50", "12:40"],
  5: ["13:30", "14:20"],
  6: ["14:20", "15:10"],
};

export default async function AdminTimetable({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const s = await requireRole("ADMIN");
  const sp = await searchParams;
  const d = await withRls(s.actor, async (db) => {
    const batches = await db.many<{ id: string; name: string }>(
      "SELECT b.id, b.name FROM batches b JOIN academic_terms t ON t.id = b.term_id AND t.is_current ORDER BY b.name",
    );
    const batch = batches.find((b) => b.id === sp.batch) ?? batches[0];
    if (!batch) return { batches, batch: null, slots: [], subjects: [], faculty: [] };
    const [slots, subjects, faculty] = await Promise.all([
      batchTimetable(db, batch.id),
      db.many<{ id: string; code: string; name: string; faculty_id: string | null }>("SELECT id, code, name, faculty_id FROM subjects WHERE batch_id = $1 ORDER BY code", [batch.id]),
      db.many<{ id: string; full_name: string }>("SELECT id, full_name FROM users WHERE role = 'FACULTY' AND is_active ORDER BY full_name"),
    ]);
    return { batches, batch, slots, subjects, faculty };
  });

  if (!d.batch) return <EmptyState title="No batches in the current term">Create one under Academics first.</EmptyState>;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Timetable" description="Monday–Saturday, six periods (P1–4 forenoon, P5–6 afternoon). Faculty Automatic mode reads this grid." />
      {d.batches.length > 1 ? (
        <nav className="flex gap-2 overflow-x-auto">
          {d.batches.map((b) => (
            <Link key={b.id} href={`/admin/timetable?batch=${b.id}`} className={cn("rounded-full border px-3 py-1.5 text-sm", b.id === d.batch!.id ? "bg-brand text-brand-foreground" : "bg-card")}>
              {b.name}
            </Link>
          ))}
        </nav>
      ) : null}
      <TimetableGrid slots={d.slots} showFaculty highlightToday={istNow().dayOfWeek} />
      <Card>
        <CardHeader>
          <CardTitle>Set a period</CardTitle>
          <CardDescription>Saving over an existing day + period replaces it. A faculty member cannot be in two batches in the same period.</CardDescription>
        </CardHeader>
        <CardContent>
          <JsonForm action="/api/admin/timetable" method="PUT" extra={{ batchId: d.batch.id }} submitLabel="Save period" resetOnSuccess={false} className="sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Day" htmlFor="tt-day">
              <Select id="tt-day" name="dayOfWeek" data-number="" defaultValue="1">
                {[1, 2, 3, 4, 5, 6].map((x) => (
                  <option key={x} value={x}>
                    {DAY_NAMES[x]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Period" htmlFor="tt-p">
              <Select id="tt-p" name="periodNumber" data-number="" defaultValue="1">
                {[1, 2, 3, 4, 5, 6].map((p) => (
                  <option key={p} value={p}>
                    P{p} ({DEFAULT_TIMES[p][0]})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Subject" htmlFor="tt-sub">
              <Select id="tt-sub" name="subjectId" required>
                {d.subjects.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} — {x.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Faculty" htmlFor="tt-fac">
              <Select id="tt-fac" name="facultyId" required>
                {d.faculty.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.full_name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Start" htmlFor="tt-start">
              <Input id="tt-start" name="startTime" type="time" defaultValue="09:00" required />
            </Field>
            <Field label="End" htmlFor="tt-end">
              <Input id="tt-end" name="endTime" type="time" defaultValue="09:50" required />
            </Field>
          </JsonForm>
          <p className="mt-3 text-xs text-muted-foreground">
            Default bell: {Object.entries(DEFAULT_TIMES).map(([p, [a, b]]) => `P${p} ${a}–${b}`).join(" · ")}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
