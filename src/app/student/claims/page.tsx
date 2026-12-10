import { notFound } from "next/navigation";
import { Paperclip } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { getStudentReport } from "@/lib/data/student";
import { claimEligibility, CLAIM_LABEL, claimDeadline, PLANNED_DEADLINE_WORKING_DAYS, UNFORESEEN_DEADLINE_DAYS } from "@/lib/leave/rules";
import { formatDate, istNow } from "@/lib/time";
import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from "@/components/ui/primitives";
import { ClaimStatusBadge } from "@/components/app/status";
import { ClaimForm } from "./claim-form";

export const metadata = { title: "Leave & claims" };

export default async function StudentClaims() {
  const s = await requireRole("STUDENT");
  const report = await withRls(s.actor, (db) => getStudentReport(db, s.userId));
  if (!report) notFound();
  const c = report.overall.counts;
  const gate = claimEligibility(c.present, c.conducted);
  const today = istNow().date;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Leave & co-curricular claims"
        description={
          <>
            Medical / personal leave: file within <strong>{UNFORESEEN_DEADLINE_DAYS} days</strong> of returning. Co-curricular claims: within{" "}
            <strong>{PLANNED_DEADLINE_WORKING_DAYS} working days</strong> of the event. Claims are verified by your faculty, then approved by the coordinator.
          </>
        }
      />

      {gate.eligible ? (
        <Card>
          <CardHeader>
            <CardTitle>New request</CardTitle>
            <CardDescription>Physical attendance: {report.overall.actualPct}. Attach a certificate or letter if you have one (PDF, PNG or JPEG, up to 2 MB).</CardDescription>
          </CardHeader>
          <CardContent>
            <ClaimForm today={today} termStart={report.profile.termStart ?? today} />
          </CardContent>
        </Card>
      ) : (
        <Alert tone="critical" title="Claim submission blocked">
          {gate.message}
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>My requests</CardTitle>
        </CardHeader>
        <CardContent>
          {report.claims.length === 0 ? (
            <p className="text-sm text-muted-foreground">You have not filed any requests this term.</p>
          ) : (
            <ul className="divide-y">
              {report.claims.map((cl) => (
                <li key={cl.id} className="flex flex-col gap-2 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{CLAIM_LABEL[cl.claimType]}</p>
                    <ClaimStatusBadge status={cl.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(cl.startDate)} – {formatDate(cl.endDate)} · filed {formatDate(istNow(new Date(cl.submittedAt)).date)}
                    {cl.status === "PENDING" ? ` · deadline was ${formatDate(claimDeadline(cl.claimType, cl.endDate))}` : ""}
                  </p>
                  <p className="text-sm">{cl.reason}</p>
                  {cl.hasAttachment ? (
                    <a href={`/api/claims/${cl.id}/attachment`} className="flex items-center gap-1 text-sm text-brand-accent underline">
                      <Paperclip className="size-4" /> Attachment
                    </a>
                  ) : null}
                  {cl.periodsEngaged !== null ? (
                    <p className="text-xs text-muted-foreground">
                      Faculty verified {cl.periodsEngaged} periods{cl.verifiedBy ? ` (${cl.verifiedBy})` : ""}
                      {cl.facultyRemarks ? ` — “${cl.facultyRemarks}”` : ""}
                    </p>
                  ) : null}
                  {cl.adminRemarks ? <p className="text-xs text-muted-foreground">Coordinator: “{cl.adminRemarks}”</p> : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
