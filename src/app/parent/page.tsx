import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { getStudentReport, linkedStudents } from "@/lib/data/student";
import { StudentReportView, LogGrid } from "@/components/app/student-report";
import { LogFilterForm, applyLogFilters, parseLogFilters } from "@/components/app/log-filter";
import { Card, CardContent, CardHeader, CardTitle, EmptyState } from "@/components/ui/primitives";
import { ClaimStatusBadge } from "@/components/app/status";
import { formatDate } from "@/lib/time";
import { CLAIM_LABEL } from "@/lib/leave/rules";
import { cn } from "@/lib/utils";

export const metadata = { title: "My ward" };

export default async function ParentHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requireRole("PARENT");
  const sp = await searchParams;
  const { wards, report } = await withRls(s.actor, async (db) => {
    const wards = await linkedStudents(db, s.userId);
    const wanted = typeof sp.student === "string" ? sp.student : wards[0]?.id;
    // Only ids from the guardian's own links are accepted; RLS would also hide any other.
    const id = wards.find((w) => w.id === wanted)?.id ?? wards[0]?.id;
    return { wards, report: id ? await getStudentReport(db, id) : null };
  });

  if (!report) {
    return <EmptyState title="No student linked to this account">Ask the program coordinator to link your ward&apos;s register number.</EmptyState>;
  }
  const filters = parseLogFilters(sp);
  return (
    <div className="flex flex-col gap-5">
      {wards.length > 1 ? (
        <nav aria-label="Select ward" className="flex flex-wrap gap-2">
          {wards.map((w) => (
            <Link
              key={w.id}
              href={`/parent?student=${w.id}`}
              className={cn("rounded-full border px-3 py-1.5 text-sm", w.id === report.profile.id ? "bg-brand text-brand-foreground" : "bg-card")}
            >
              {w.full_name} ({w.register_number})
            </Link>
          ))}
        </nav>
      ) : null}
      <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Read-only guardian view. Contact the program coordinator for corrections.</p>
      <StudentReportView report={report} />

      <Card>
        <CardHeader>
          <CardTitle>Full attendance log</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 px-0 sm:px-0">
          <div className="px-4 sm:px-5">
            <LogFilterForm report={report} filters={filters} hidden={{ student: report.profile.id }} />
          </div>
          <LogGrid entries={applyLogFilters(report, filters)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Leave & claims</CardTitle>
        </CardHeader>
        <CardContent>
          {report.claims.length === 0 ? (
            <p className="text-sm text-muted-foreground">No leave or claims filed.</p>
          ) : (
            <ul className="divide-y">
              {report.claims.map((c) => (
                <li key={c.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">{CLAIM_LABEL[c.claimType]}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(c.startDate)} – {formatDate(c.endDate)}
                    </p>
                  </div>
                  <ClaimStatusBadge status={c.status} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
