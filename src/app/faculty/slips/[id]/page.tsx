import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { getSessionDetail } from "@/lib/attendance/service";
import { HttpError } from "@/lib/api";
import { formatDate, formatInstant } from "@/lib/time";
import { Alert, Card, CardContent, PageHeader } from "@/components/ui/primitives";
import { SlipEditor } from "./slip-editor";

export const metadata = { title: "Attendance slip" };

export default async function SlipPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("FACULTY", "ADMIN");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await withRls(s.actor, (db) => getSessionDetail(db, s, id)).catch((e) => {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  });
  if (!d) notFound();
  const present = d.records.filter((r) => r.status === "PRESENT").length;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={`${d.subjectCode} · ${d.subjectName}`} description={`${d.batchName} · ${formatDate(d.date)} · Period ${d.period} (${d.sessionType.toLowerCase()})`} />
      <Card className="mb-4">
        <CardContent className="grid grid-cols-2 gap-3 pt-4 text-sm sm:grid-cols-4 sm:pt-5">
          <div>
            <p className="text-xs text-muted-foreground">Present / Absent</p>
            <p className="font-semibold tabular">
              <span className="text-safe">{present}</span> / <span className="text-critical">{d.records.length - present}</span>
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Mode</p>
            <p className="font-semibold">{d.entryMode.toLowerCase()}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Taken by</p>
            <p className="font-semibold">{d.conductedBy}</p>
            {d.isSubstitute ? <p className="text-xs text-muted-foreground">substitute for {d.scheduledName}</p> : null}
            {d.coTeachers.length ? <p className="text-xs text-muted-foreground">with {d.coTeachers.join(", ")}</p> : null}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Submitted</p>
            <p className="font-semibold">{formatInstant(d.submittedAt)}</p>
            {d.updatedAt !== d.submittedAt ? <p className="text-xs text-muted-foreground">edited {formatInstant(d.updatedAt)}</p> : null}
          </div>
        </CardContent>
      </Card>
      {d.editable ? (
        d.editableUntil ? (
          <Alert className="mb-4">Corrections allowed until {formatInstant(d.editableUntil)}. Every change is logged with your reason.</Alert>
        ) : (
          <Alert className="mb-4">Coordinator override: corrections are logged with your reason.</Alert>
        )
      ) : (
        <Alert tone="warning" className="mb-4" title="Locked">
          The edit window has closed. Contact the program coordinator for corrections.
        </Alert>
      )}
      <SlipEditor sessionId={d.id} records={d.records} editable={d.editable} />
    </div>
  );
}
