import type { StudentReport } from "@/lib/data/student";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/primitives";
import { isISODate } from "@/lib/time";

export interface LogFilters {
  subject?: string;
  from?: string;
  to?: string;
  status?: "P" | "A" | "L";
}

export function parseLogFilters(sp: Record<string, string | string[] | undefined>): LogFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const from = one("from");
  const to = one("to");
  const status = one("status");
  return {
    subject: one("subject") || undefined,
    from: from && isISODate(from) ? from : undefined,
    to: to && isISODate(to) ? to : undefined,
    status: status === "P" || status === "A" || status === "L" ? status : undefined,
  };
}

export function applyLogFilters(report: StudentReport, f: LogFilters) {
  // A status filter keeps whole days that contain at least one matching period.
  const days = new Set(report.log.filter((e) => !f.status || e.mark === f.status).map((e) => e.date));
  return report.log.filter(
    (e) =>
      (!f.subject || e.subjectId === f.subject) &&
      (!f.from || e.date >= f.from) &&
      (!f.to || e.date <= f.to) &&
      (!f.status || days.has(e.date)),
  );
}

export function LogFilterForm({ report, filters, hidden }: { report: StudentReport; filters: LogFilters; hidden?: Record<string, string> }) {
  return (
    <form method="get" className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-5 sm:items-end">
      {hidden ? Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />) : null}
      <Field label="Subject" htmlFor="f-subject">
        <Select id="f-subject" name="subject" defaultValue={filters.subject ?? ""}>
          <option value="">All subjects</option>
          {report.subjects.map((s) => (
            <option key={s.subjectId} value={s.subjectId}>
              {s.code} — {s.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Status" htmlFor="f-status">
        <Select id="f-status" name="status" defaultValue={filters.status ?? ""}>
          <option value="">Any</option>
          <option value="A">Days with an absence</option>
          <option value="L">Days with leave</option>
          <option value="P">Days with presence</option>
        </Select>
      </Field>
      <Field label="From" htmlFor="f-from">
        <Input id="f-from" type="date" name="from" defaultValue={filters.from ?? ""} />
      </Field>
      <Field label="To" htmlFor="f-to">
        <Input id="f-to" type="date" name="to" defaultValue={filters.to ?? ""} />
      </Field>
      <Button type="submit" variant="secondary" className="h-11">
        Apply filters
      </Button>
    </form>
  );
}
