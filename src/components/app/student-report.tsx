import Link from "next/link";
import { Download, FileText, Target, Award, CalendarCheck } from "lucide-react";
import type { StudentReport, LogEntry } from "@/lib/data/student";
import { MARK_SLABS, SAFE_PCT, MIN_PCT } from "@/lib/attendance/calc";
import { formatDate } from "@/lib/time";
import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, Td, Th } from "@/components/ui/primitives";
import { buttonVariants } from "@/components/ui/button";
import { BandBadge, MarkCell } from "./status";
import { cn } from "@/lib/utils";

const BAND_RING = {
  SAFE: "border-safe/50",
  WARNING: "border-warning/60",
  CRITICAL: "border-critical/60",
  NO_DATA: "border-border",
} as const;

export function StudentReportView({ report, logHref }: { report: StudentReport; logHref?: string }) {
  const { profile, overall, subjects } = report;
  const c = overall.counts;
  const attended = c.present + c.leave;
  const pendingClaims = report.claims.filter((x) => x.status === "PENDING" || x.status === "FACULTY_VERIFIED").length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{profile.fullName}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="font-mono">{profile.registerNumber}</span>
            {profile.batchName ? ` · ${profile.batchName}` : ""}
            {profile.termName ? ` · ${profile.termName}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/reports/student/${profile.id}/pdf`} className={buttonVariants({ variant: "default", size: "sm" })}>
            <FileText /> Progress report (PDF)
          </a>
          <a href={`/api/reports/student/${profile.id}/csv`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Download /> Log (CSV)
          </a>
        </div>
      </div>

      {overall.band === "CRITICAL" ? (
        <Alert tone="critical" title={`Attendance shortage — below ${MIN_PCT}%`}>
          Effective attendance is {overall.effectivePct}. Students below {MIN_PCT}% are not eligible for assessments and cannot file new leave claims.
          Attend the next <strong>{overall.needed}</strong> classes without a break to return to {SAFE_PCT}%.
        </Alert>
      ) : overall.band === "WARNING" ? (
        <Alert tone="warning" title={`Condonation zone — below ${SAFE_PCT}%`}>
          Effective attendance is {overall.effectivePct}. Attend the next <strong>{overall.needed}</strong> classes to return to the safe zone.
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className={cn("border-2", BAND_RING[overall.band])}>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <CalendarCheck className="size-4" aria-hidden /> Aggregate attendance
            </CardDescription>
            <div className="flex items-baseline gap-2">
              <span className="tabular text-4xl font-bold">{overall.effectivePct}</span>
            </div>
            <BandBadge band={overall.band} className="self-start" />
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            <span className="tabular">
              {attended}/{c.conducted} periods · physical {overall.actualPct}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Award className="size-4" aria-hidden /> Attendance marks
            </CardDescription>
            <span className="tabular text-4xl font-bold">
              {overall.marks}
              <span className="text-lg font-semibold text-muted-foreground">/5</span>
            </span>
          </CardHeader>
          <CardContent>
            <ul className="grid grid-cols-3 gap-1 text-[11px] text-muted-foreground tabular">
              {MARK_SLABS.map((s, i) => (
                <li key={s.min} className={cn("rounded px-1.5 py-0.5", s.marks === overall.marks && "bg-brand-soft font-semibold text-foreground")}>
                  {i === 0 ? "≥95" : `${s.min}–${MARK_SLABS[i - 1].min - 1}`}% → {s.marks}
                </li>
              ))}
              <li className={cn("rounded px-1.5 py-0.5", overall.marks === 0 && "bg-brand-soft font-semibold text-foreground")}>&lt;76% → 0</li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Target className="size-4" aria-hidden /> {SAFE_PCT}% predictor
            </CardDescription>
            {c.conducted === 0 ? (
              <span className="text-sm text-muted-foreground">No classes conducted yet.</span>
            ) : overall.needed > 0 ? (
              <>
                <span className="tabular text-4xl font-bold text-critical">{overall.needed}</span>
                <span className="text-sm">consecutive classes needed to reach {SAFE_PCT}%</span>
              </>
            ) : (
              <>
                <span className="tabular text-4xl font-bold text-safe">{overall.canMiss}</span>
                <span className="text-sm">classes you can miss and stay at or above {SAFE_PCT}%</span>
              </>
            )}
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Period summary</CardDescription>
            <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm tabular">
              <dt className="text-muted-foreground">Conducted</dt>
              <dd className="text-right font-semibold">{c.conducted}</dd>
              <dt className="text-muted-foreground">Present</dt>
              <dd className="text-right font-semibold text-safe">{c.present}</dd>
              <dt className="text-muted-foreground">Absent</dt>
              <dd className="text-right font-semibold text-critical">{c.absent}</dd>
              <dt className="text-muted-foreground">Approved leave</dt>
              <dd className="text-right font-semibold text-leave">{c.leave}</dd>
              <dt className="text-muted-foreground">Claims in review</dt>
              <dd className="text-right font-semibold">{pendingClaims}</dd>
            </dl>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Subject-wise attendance</CardTitle>
          <CardDescription>Effective % counts approved leave and co-curricular claims as attended. Raw class records are never altered.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-0">
          <Table>
            <thead>
              <tr>
                <Th>Subject</Th>
                <Th className="text-right">Conducted</Th>
                <Th className="text-right">Attended</Th>
                <Th className="text-right">Absent</Th>
                <Th className="text-right">Leave</Th>
                <Th className="text-right">Effective</Th>
                <Th>Status</Th>
                <Th className="text-right">Marks</Th>
              </tr>
            </thead>
            <tbody className="tabular">
              {subjects.map((s) => (
                <tr key={s.subjectId}>
                  <Td>
                    <div className="font-medium">{s.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.code}
                      {s.faculty ? ` · ${s.faculty}` : ""}
                    </div>
                  </Td>
                  <Td className="text-right">{s.summary.counts.conducted}</Td>
                  <Td className="text-right">{s.summary.counts.present}</Td>
                  <Td className="text-right">{s.summary.counts.absent}</Td>
                  <Td className="text-right">{s.summary.counts.leave}</Td>
                  <Td className="text-right font-semibold">{s.summary.effectivePct}</Td>
                  <Td>
                    <BandBadge band={s.summary.band} short />
                  </Td>
                  <Td className="text-right font-semibold">{s.summary.marks}</Td>
                </tr>
              ))}
              <tr className="bg-muted/50 font-semibold">
                <Td>Aggregate</Td>
                <Td className="text-right">{c.conducted}</Td>
                <Td className="text-right">{c.present}</Td>
                <Td className="text-right">{c.absent}</Td>
                <Td className="text-right">{c.leave}</Td>
                <Td className="text-right">{overall.effectivePct}</Td>
                <Td>
                  <BandBadge band={overall.band} short />
                </Td>
                <Td className="text-right">{overall.marks}</Td>
              </tr>
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>Recent days</CardTitle>
            <CardDescription>Period-wise marks for the last 5 class days.</CardDescription>
          </div>
          {logHref ? (
            <Link href={logHref} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Full log
            </Link>
          ) : null}
        </CardHeader>
        <CardContent className="px-0 sm:px-0">
          <LogGrid entries={report.log} limitDays={5} />
        </CardContent>
      </Card>
    </div>
  );
}

/** Date × Period grid (P / A / L), newest first. */
export function LogGrid({ entries, limitDays }: { entries: LogEntry[]; limitDays?: number }) {
  const byDate = new Map<string, Map<number, LogEntry>>();
  for (const e of entries) {
    const m = byDate.get(e.date) ?? new Map<number, LogEntry>();
    m.set(e.period, e);
    byDate.set(e.date, m);
  }
  let dates = [...byDate.keys()].sort().reverse();
  if (limitDays) dates = dates.slice(0, limitDays);
  if (dates.length === 0) return <p className="px-5 pb-5 text-sm text-muted-foreground">No attendance recorded for this selection.</p>;
  return (
    <>
      <Table>
        <thead>
          <tr>
            <Th>Date</Th>
            {[1, 2, 3, 4, 5, 6].map((p) => (
              <Th key={p} className="text-center">
                P{p}
                <span className="block text-[10px] font-normal normal-case">{p <= 4 ? "FN" : "AN"}</span>
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((d) => {
            const row = byDate.get(d)!;
            return (
              <tr key={d}>
                <Td className="whitespace-nowrap font-medium tabular">{formatDate(d)}</Td>
                {[1, 2, 3, 4, 5, 6].map((p) => {
                  const e = row.get(p);
                  return (
                    <Td key={p} className="text-center">
                      {e ? (
                        <div className="flex flex-col items-center gap-0.5">
                          <MarkCell mark={e.mark} title={`${e.subjectCode} ${e.subjectName}${e.conductedBy ? ` · ${e.conductedBy}` : ""}${e.isSubstitute ? " (substitute)" : ""}`} />
                          <span className="text-[10px] text-muted-foreground">{e.subjectCode}</span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground" aria-label="No class">
                          ·
                        </span>
                      )}
                    </Td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </Table>
      <p className="flex flex-wrap items-center gap-3 px-5 pt-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <MarkCell mark="P" /> Present
        </span>
        <span className="flex items-center gap-1">
          <MarkCell mark="A" /> Absent
        </span>
        <span className="flex items-center gap-1">
          <MarkCell mark="L" /> Approved leave / claim
        </span>
        <span>FN = Forenoon (P1–4) · AN = Afternoon (P5–6)</span>
      </p>
    </>
  );
}
