import Link from "next/link";
import { CheckSquare, Clock, Repeat, PencilLine } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { withRls } from "@/lib/db";
import { facultyDay, lookbackDays, pendingAttendance } from "@/lib/data/faculty";
import { formatDate, istNow, DAY_NAMES } from "@/lib/time";
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Alert } from "@/components/ui/primitives";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata = { title: "Today" };

export default async function FacultyHome() {
  const s = await requireRole("FACULTY", "ADMIN");
  const now = istNow();
  const { today, pending } = await withRls(s.actor, async (db) => ({
    today: await facultyDay(db, s.userId, now.date),
    pending: await pendingAttendance(db, s.userId, await lookbackDays(db)),
  }));
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={`Hello, ${s.name.split(" ")[0]}`} description={`${DAY_NAMES[now.dayOfWeek]}, ${formatDate(now.date)} · ${now.time} IST`} />

      <div className="grid grid-cols-3 gap-2">
        {[
          { href: "/faculty/take?mode=auto", label: "Automatic", Icon: CheckSquare },
          { href: "/faculty/take?mode=manual", label: "Manual", Icon: PencilLine },
          { href: "/faculty/take?mode=substitute", label: "Substitute", Icon: Repeat },
        ].map(({ href, label, Icon }) => (
          <Link key={href} href={href} className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border bg-card p-3 text-sm font-semibold shadow-sm hover:bg-muted">
            <Icon className="size-6 text-brand dark:text-brand-accent" aria-hidden />
            {label}
          </Link>
        ))}
      </div>

      {pending.length > 0 ? (
        <Alert tone="warning" title={`${pending.length} period${pending.length === 1 ? "" : "s"} waiting for attendance`}>
          <Link href="/faculty/pending" className="font-semibold underline">
            Open the pending queue
          </Link>
        </Alert>
      ) : (
        <Alert tone="safe">No pending attendance. Well done.</Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Today&apos;s classes</CardTitle>
        </CardHeader>
        <CardContent>
          {today.length === 0 ? (
            <p className="text-sm text-muted-foreground">No timetabled classes today.</p>
          ) : (
            <ul className="divide-y">
              {today.map((c) => (
                <li key={c.slotId} className="flex items-center gap-3 py-3">
                  <span className="w-14 shrink-0 text-center">
                    <span className="block text-xs text-muted-foreground">P{c.period}</span>
                    <span className="block text-sm font-semibold tabular">{c.startTime}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {c.subjectCode} · {c.subjectName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{c.batchName}</span>
                  </span>
                  {c.state === "SUBMITTED" ? (
                    <Link href={`/faculty/slips/${c.sessionId}`} className="rounded-full bg-safe-soft px-2 py-1 text-xs font-semibold text-safe">
                      Submitted
                    </Link>
                  ) : c.state === "PENDING" ? (
                    <Link href="/faculty/take?mode=auto" className={cn(buttonVariants({ size: "sm" }))}>
                      <Clock /> Take now
                    </Link>
                  ) : (
                    <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">Upcoming</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
