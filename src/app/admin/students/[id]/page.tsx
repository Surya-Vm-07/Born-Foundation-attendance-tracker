import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { getStudentReport } from "@/lib/data/student";
import { StudentReportView, LogGrid } from "@/components/app/student-report";
import { LogFilterForm, applyLogFilters, parseLogFilters } from "@/components/app/log-filter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";

export const metadata = { title: "Student report" };

export default async function AdminStudent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const s = await requireRole("ADMIN");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const report = await withRls(s.actor, (db) => getStudentReport(db, id));
  if (!report) notFound();
  const filters = parseLogFilters(await searchParams);
  return (
    <div className="flex flex-col gap-5">
      <StudentReportView report={report} />
      <Card>
        <CardHeader>
          <CardTitle>Full log</CardTitle>
          {report.profile.guardianPhone ? <p className="text-sm text-muted-foreground">Guardian phone: {report.profile.guardianPhone}</p> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4 px-0 sm:px-0">
          <div className="px-4 sm:px-5">
            <LogFilterForm report={report} filters={filters} />
          </div>
          <LogGrid entries={applyLogFilters(report, filters)} />
        </CardContent>
      </Card>
    </div>
  );
}
