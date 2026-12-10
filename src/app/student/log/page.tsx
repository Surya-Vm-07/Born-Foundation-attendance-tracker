import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { getStudentReport } from "@/lib/data/student";
import { LogGrid } from "@/components/app/student-report";
import { LogFilterForm, applyLogFilters, parseLogFilters } from "@/components/app/log-filter";
import { Card, CardContent, PageHeader } from "@/components/ui/primitives";

export const metadata = { title: "Attendance log" };

export default async function StudentLog({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireRole("STUDENT");
  const report = await withRls(s.actor, (db) => getStudentReport(db, s.userId));
  if (!report) notFound();
  const filters = parseLogFilters(await searchParams);
  const entries = applyLogFilters(report, filters);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Date-wise & period-wise log" description="Every period recorded for you this term. Hover or long-press a mark for the subject and teacher." />
      <LogFilterForm report={report} filters={filters} />
      <Card>
        <CardContent className="px-0 pt-4 sm:px-0 sm:pt-4">
          <LogGrid entries={entries} />
        </CardContent>
      </Card>
    </div>
  );
}
