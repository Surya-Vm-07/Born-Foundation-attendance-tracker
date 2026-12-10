import Link from "next/link";
import { AlertOctagon, BellRing, Inbox, Clock, Users, TrendingDown } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { studentAggregates, absenceStreaks } from "@/lib/data/aggregate";
import { lookbackDays, pendingAttendance } from "@/lib/data/faculty";
import { ABSENCE_FLAG_DAYS, formatPct } from "@/lib/attendance/calc";
import { formatDate, formatInstant } from "@/lib/time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, Table, Td, Th, Alert } from "@/components/ui/primitives";
import { BandBadge } from "@/components/app/status";
import { ActionButton } from "@/components/app/json-form";

export const metadata = { title: "Coordinator dashboard" };

export default async function AdminHome() {
  const s = await requireRole("ADMIN");
  const d = await withRls(s.actor, async (db) => {
    const [aggs, streaks, pending, claims, notes, lastScan] = await Promise.all([
      studentAggregates(db),
      absenceStreaks(db),
      lookbackDays(db).then((lb) => pendingAttendance(db, null, lb)),
      db.many<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM leave_claims WHERE status IN ('PENDING','FACULTY_VERIFIED') GROUP BY status"),
      db.many<{ id: number; kind: string; status: string; created_at: Date; payload: { studentName?: string; registerNumber?: string; message?: string } }>(
        "SELECT id, kind, status, created_at, payload FROM notifications ORDER BY id DESC LIMIT 8",
      ),
      db.maybe<{ created_at: Date }>("SELECT created_at FROM audit_logs WHERE action = 'RISK_SCAN' ORDER BY id DESC LIMIT 1"),
    ]);
    return { aggs, streaks, pending, claims, notes, lastScan };
  });

  const byBand = { SAFE: 0, WARNING: 0, CRITICAL: 0, NO_DATA: 0 };
  let att = 0;
  let con = 0;
  for (const a of d.aggs) {
    byBand[a.summary.band]++;
    att += a.summary.counts.present + a.summary.counts.leave;
    con += a.summary.counts.conducted;
  }
  const flagged = d.aggs
    .map((a) => ({ a, st: d.streaks.get(a.studentId) }))
    .filter((x) => x.st && x.st.streak >= ABSENCE_FLAG_DAYS)
    .sort((x, y) => y.st!.streak - x.st!.streak);
  const shortage = d.aggs
    .filter((a) => a.summary.band === "CRITICAL" || a.summary.band === "WARNING")
    .sort((x, y) => x.summary.counts.present + x.summary.counts.leave - (y.summary.counts.present + y.summary.counts.leave));
  const claimN = (st: string) => d.claims.find((c) => c.status === st)?.n ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Coordinator dashboard"
        description="Live attendance health across all current batches."
        actions={
          <ActionButton action="/api/admin/risk-scan" variant="outline" size="sm">
            <BellRing /> Run risk scan & alerts
          </ActionButton>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi icon={Users} label="Active students" value={String(d.aggs.length)} />
        <Kpi icon={TrendingDown} label="Average attendance" value={formatPct(att, con)} />
        <Kpi icon={AlertOctagon} label="Below 75%" value={String(byBand.CRITICAL)} tone="critical" />
        <Kpi icon={Inbox} label="Claims to decide" value={String(claimN("FACULTY_VERIFIED"))} href="/admin/claims" sub={`${claimN("PENDING")} with faculty`} />
        <Kpi icon={Clock} label="Pending periods" value={String(d.pending.length)} href="/faculty/pending" tone={d.pending.length ? "warning" : undefined} />
      </div>

      <Card className={flagged.length ? "border-2 border-critical/50" : undefined}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertOctagon className="size-5 text-critical" aria-hidden /> {ABSENCE_FLAG_DAYS}-day consecutive absence
          </CardTitle>
          <CardDescription>
            Students absent from every period for {ABSENCE_FLAG_DAYS}+ consecutive class days without approved leave.
            {d.lastScan ? ` Last background scan: ${formatInstant(d.lastScan.created_at)}.` : " The background scan has not run yet."}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-0">
          {flagged.length === 0 ? (
            <p className="px-5 text-sm text-muted-foreground">No students flagged.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Absent since</Th>
                  <Th className="text-right">Class days</Th>
                  <Th>Guardian</Th>
                </tr>
              </thead>
              <tbody>
                {flagged.map(({ a, st }) => (
                  <tr key={a.studentId} className="bg-critical-soft/40">
                    <Td>
                      <Link href={`/admin/students/${a.studentId}`} className="font-medium underline-offset-2 hover:underline">
                        {a.fullName}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{a.registerNumber}</div>
                    </Td>
                    <Td>{st!.since ? formatDate(st!.since) : "—"}</Td>
                    <Td className="text-right text-lg font-bold text-critical tabular">{st!.streak}</Td>
                    <Td className="font-mono text-xs">{a.guardianPhone ?? "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <Card>
          <CardHeader>
            <CardTitle>Shortage watchlist</CardTitle>
            <CardDescription>
              {byBand.CRITICAL} below 75% · {byBand.WARNING} in the 75–84.9% condonation zone · {byBand.SAFE} safe
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-0">
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th className="text-right">Effective</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Need</Th>
                </tr>
              </thead>
              <tbody className="tabular">
                {shortage.map((a) => (
                  <tr key={a.studentId}>
                    <Td>
                      <Link href={`/admin/students/${a.studentId}`} className="font-medium underline-offset-2 hover:underline">
                        {a.fullName}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{a.registerNumber}</div>
                    </Td>
                    <Td className="text-right font-semibold">{a.summary.effectivePct}</Td>
                    <Td>
                      <BandBadge band={a.summary.band} short />
                    </Td>
                    <Td className="text-right text-xs">{a.summary.needed} classes</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Guardian alerts</CardTitle>
            <CardDescription>
              Queued when a student drops below 85% or 75%, or hits {ABSENCE_FLAG_DAYS} absent days.
              {process.env.ALERT_WEBHOOK_URL ? " Delivered to the configured webhook." : " No ALERT_WEBHOOK_URL is set, so alerts are recorded but not sent."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {d.notes.length === 0 ? (
              <Alert>No alerts yet. Run the risk scan to evaluate all students.</Alert>
            ) : (
              <ul className="divide-y text-sm">
                {d.notes.map((n) => (
                  <li key={n.id} className="py-2">
                    <p className="font-medium">
                      {n.payload.studentName} <span className="font-mono text-xs text-muted-foreground">{n.payload.registerNumber}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {n.kind.replace("_", " ").toLowerCase()} · {n.status.toLowerCase()} · {formatInstant(n.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  sub,
  href,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub?: string;
  href?: string;
  tone?: "critical" | "warning";
}) {
  const body = (
    <Card className="h-full p-4">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-4" /> {label}
      </p>
      <p className={`mt-1 text-2xl font-bold tabular ${tone === "critical" ? "text-critical" : tone === "warning" ? "text-warning" : ""}`}>{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </Card>
  );
  return href ? (
    <Link href={href} className="block hover:opacity-90">
      {body}
    </Link>
  ) : (
    body
  );
}
