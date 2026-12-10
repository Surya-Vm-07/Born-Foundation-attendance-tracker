import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { attendanceSlips } from "@/lib/data/faculty";
import { addDays, formatDate, formatInstant, istNow, isISODate } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { Card, CardContent, Field, Input, PageHeader, Table, Td, Th, EmptyState } from "@/components/ui/primitives";

export const metadata = { title: "Attendance slips" };

export default async function Slips({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("FACULTY", "ADMIN");
  const sp = await searchParams;
  const today = istNow().date;
  const from = sp.from && isISODate(sp.from) ? sp.from : addDays(today, -13);
  const to = sp.to && isISODate(sp.to) ? sp.to : today;
  const rows = await withRls(s.actor, (db) => attendanceSlips(db, s.role === "ADMIN" && sp.scope === "all" ? null : s.userId, { from, to }));
  const conducted = rows.filter((r) => r.role === "CONDUCTOR").length;
  const byDate = new Map<string, number>();
  for (const r of rows) byDate.set(r.date, (byDate.get(r.date) ?? 0) + 1);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Attendance slips" description="Every class you submitted. Corrections are allowed inside the edit window shown on each slip." />
      <form method="get" className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-4 sm:items-end">
        {s.role === "ADMIN" ? <input type="hidden" name="scope" value={sp.scope ?? ""} /> : null}
        <Field label="From" htmlFor="from">
          <Input id="from" name="from" type="date" defaultValue={from} max={today} />
        </Field>
        <Field label="To" htmlFor="to">
          <Input id="to" name="to" type="date" defaultValue={to} max={today} />
        </Field>
        <Button type="submit" variant="secondary" className="h-11">
          Show
        </Button>
        {s.role === "ADMIN" ? (
          <Link href={`/faculty/slips?scope=${sp.scope === "all" ? "" : "all"}&from=${from}&to=${to}`} className="text-sm text-brand-accent underline">
            {sp.scope === "all" ? "Only my classes" : "All faculty"}
          </Link>
        ) : null}
      </form>

      <div className="grid grid-cols-3 gap-2 text-center tabular">
        <Card className="p-3">
          <p className="text-xs text-muted-foreground">Hours conducted</p>
          <p className="text-2xl font-bold">{conducted}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-muted-foreground">Co-taught</p>
          <p className="text-2xl font-bold">{rows.length - conducted}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-muted-foreground">Teaching days</p>
          <p className="text-2xl font-bold">{byDate.size}</p>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">One period = one contact hour. Range: {formatDate(from)} – {formatDate(to)}.</p>

      {rows.length === 0 ? (
        <EmptyState title="No submitted classes in this range" />
      ) : (
        <Card>
          <CardContent className="px-0 pt-2 sm:px-0 sm:pt-2">
            <Table>
              <thead>
                <tr>
                  <Th>Date / period</Th>
                  <Th>Class</Th>
                  <Th className="text-right">P / A</Th>
                  <Th>Mode</Th>
                  <Th className="hidden md:table-cell">Submitted</Th>
                </tr>
              </thead>
              <tbody className="tabular">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/50">
                    <Td className="whitespace-nowrap">
                      <Link href={`/faculty/slips/${r.id}`} className="font-medium text-brand-accent underline-offset-2 hover:underline">
                        {formatDate(r.date)} · P{r.period}
                      </Link>
                    </Td>
                    <Td>
                      <span className="font-medium">{r.subjectCode}</span> <span className="text-muted-foreground">{r.batchName}</span>
                      {s.role === "ADMIN" && r.conductedName ? <span className="block text-xs text-muted-foreground">{r.conductedName}</span> : null}
                    </Td>
                    <Td className="text-right">
                      <span className="text-safe">{r.present}</span> / <span className="text-critical">{r.absent}</span>
                    </Td>
                    <Td className="text-xs">
                      {r.entryMode.toLowerCase()}
                      {r.isSubstitute && r.scheduledName ? <span className="block text-muted-foreground">for {r.scheduledName}</span> : null}
                      {r.role === "CO_TEACHER" ? <span className="block text-muted-foreground">co-teacher</span> : null}
                    </Td>
                    <Td className="hidden text-xs text-muted-foreground md:table-cell">{formatInstant(r.submittedAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
