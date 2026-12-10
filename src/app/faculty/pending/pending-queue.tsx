"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { api } from "@/lib/fetcher";
import { formatDate, istNow } from "@/lib/time";
import { Alert, EmptyState, Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface Item {
  date: string;
  slotId: string;
  period: number;
  startTime: string;
  endTime: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  facultyName: string | null;
}

export function PendingQueue({ isAdmin }: { isAdmin: boolean }) {
  const [all, setAll] = useState(false);
  const q = useQuery({
    queryKey: all ? ["pending", "all"] : ["pending"],
    queryFn: () => api<{ items: Item[] }>(`/api/attendance/pending${all ? "?scope=all" : ""}`),
  });
  const today = istNow().date;

  return (
    <div className="flex flex-col gap-3">
      {isAdmin ? (
        <div className="flex gap-2">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              onClick={() => setAll(v)}
              aria-pressed={all === v}
              className={cn("rounded-full border px-3 py-1.5 text-sm", all === v ? "bg-brand text-brand-foreground" : "bg-card")}
            >
              {v ? "All faculty" : "My classes"}
            </button>
          ))}
        </div>
      ) : null}
      {q.isPending ? (
        Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[72px]" />)
      ) : q.isError ? (
        <Alert tone="critical">{(q.error as Error).message}</Alert>
      ) : q.data.items.length === 0 ? (
        <EmptyState title="All caught up">Every timetabled period so far has attendance.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {q.data.items.map((i) => {
            const isToday = i.date === today;
            const href = isToday
              ? "/faculty/take?mode=auto"
              : `/faculty/take?mode=manual&date=${i.date}&batch=${i.batchId}&subject=${i.subjectId}&period=${i.period}`;
            return (
              <li key={`${i.date}-${i.slotId}`}>
                <Link href={href} className="flex min-h-[72px] items-center gap-3 rounded-xl border bg-card p-3 shadow-sm hover:bg-muted">
                  <span className={cn("w-20 shrink-0 rounded-lg px-2 py-1 text-center text-xs font-semibold", isToday ? "bg-warning-soft text-warning" : "bg-critical-soft text-critical")}>
                    {isToday ? "Today" : formatDate(i.date)}
                    <span className="block text-base">P{i.period}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {i.subjectCode} · {i.subjectName}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {i.batchName} · {i.startTime}–{i.endTime}
                      {all && i.facultyName ? ` · ${i.facultyName}` : ""}
                    </span>
                  </span>
                  <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
