import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { editWindowHours, lookbackDays } from "@/lib/data/faculty";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, PageHeader, Alert } from "@/components/ui/primitives";
import { JsonForm } from "@/components/app/json-form";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const s = await requireRole("ADMIN");
  const { hours, lookback } = await withRls(s.actor, async (db) => ({ hours: await editWindowHours(db), lookback: await lookbackDays(db) }));
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Settings" />
      <Card>
        <CardHeader>
          <CardTitle>Attendance rules</CardTitle>
          <CardDescription>The edit window is enforced inside the database (row-level policy), not only in the app.</CardDescription>
        </CardHeader>
        <CardContent>
          <JsonForm action="/api/admin/settings" method="PUT" submitLabel="Save settings" resetOnSuccess={false} className="sm:grid-cols-2">
            <Field label="Edit window (hours)" htmlFor="st-h" hint="How long a faculty member can correct their own submission. 0 = never.">
              <Input id="st-h" name="attendanceEditWindowHours" type="number" min={0} max={168} defaultValue={hours} required />
            </Field>
            <Field label="Late-entry window (days)" htmlFor="st-l" hint="Pending queue look-back and the oldest date faculty can enter without the coordinator.">
              <Input id="st-l" name="pendingLookbackDays" type="number" min={1} max={60} defaultValue={lookback} required />
            </Field>
          </JsonForm>
        </CardContent>
      </Card>
      <Alert className="mt-5" title="Fixed policy (code)">
        Safe ≥ 85% · Condonation 75–84.9% · Ineligible &lt; 75% · Claims blocked below 75% physical attendance · Medical/personal leave within 3 days ·
        Co-curricular within 10 working days · 14 consecutive absent class days are flagged.
      </Alert>
    </div>
  );
}
