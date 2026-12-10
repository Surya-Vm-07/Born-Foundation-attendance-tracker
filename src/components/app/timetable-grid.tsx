"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SlotView } from "@/lib/data/faculty";
import { DAY_SHORT } from "@/lib/time";
import { api } from "@/lib/fetcher";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Alert, Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

/** Monday–Saturday × Period 1–6. Tapping a period opens the assigned roster. */
export function TimetableGrid({ slots, showFaculty, highlightToday }: { slots: SlotView[]; showFaculty?: boolean; highlightToday?: number }) {
  const [open, setOpen] = useState<SlotView | null>(null);
  const at = new Map(slots.map((s) => [`${s.dayOfWeek}:${s.period}`, s]));
  const times = new Map<number, string>();
  for (const s of slots) if (!times.has(s.period)) times.set(s.period, `${s.startTime}–${s.endTime}`);
  return (
    <>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
          <thead>
            <tr>
              <th className="w-24 border-b p-2 text-left text-xs text-muted-foreground">Period</th>
              {[1, 2, 3, 4, 5, 6].map((d) => (
                <th key={d} className={cn("border-b p-2 text-left text-xs font-semibold uppercase", highlightToday === d && "bg-brand-soft")}>
                  {DAY_SHORT[d]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[1, 2, 3, 4, 5, 6].map((p) => (
              <tr key={p} className={p === 5 ? "border-t-4 border-t-muted" : undefined}>
                <td className="border-b p-2 align-top">
                  <span className="font-semibold">P{p}</span>
                  <span className="block text-[11px] text-muted-foreground tabular">{times.get(p) ?? ""}</span>
                  <span className="block text-[10px] uppercase text-muted-foreground">{p <= 4 ? "Forenoon" : "Afternoon"}</span>
                </td>
                {[1, 2, 3, 4, 5, 6].map((d) => {
                  const s = at.get(`${d}:${p}`);
                  return (
                    <td key={d} className={cn("border-b p-1 align-top", highlightToday === d && "bg-brand-soft/50")}>
                      {s ? (
                        <button
                          type="button"
                          onClick={() => setOpen(s)}
                          className="flex min-h-14 w-full flex-col rounded-md border bg-background p-1.5 text-left hover:border-brand"
                        >
                          <span className="text-xs font-bold">{s.subjectCode}</span>
                          <span className="truncate text-[11px] text-muted-foreground">{showFaculty ? s.facultyName : s.batchName}</span>
                        </button>
                      ) : (
                        <span className="block min-h-14 rounded-md border border-dashed" aria-label="Free period" />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open ? (
          <DialogContent
            title={`${open.subjectCode} · ${open.subjectName}`}
            description={`${DAY_SHORT[open.dayOfWeek]} · Period ${open.period} (${open.startTime}–${open.endTime}) · ${open.batchName} · ${open.facultyName ?? ""}`}
          >
            <Roster batchId={open.batchId} />
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}

function Roster({ batchId }: { batchId: string }) {
  const q = useQuery({
    queryKey: ["roster", batchId],
    queryFn: () => api<{ students: { id: string; registerNumber: string; fullName: string }[] }>(`/api/attendance/roster?batchId=${batchId}`),
  });
  return (
    <div className="flex-1 overflow-y-auto p-4">
      {q.isPending ? (
        <Skeleton className="h-64" />
      ) : q.isError ? (
        <Alert tone="critical">{(q.error as Error).message}</Alert>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted-foreground">{q.data.students.length} students assigned</p>
          <ol className="divide-y rounded-lg border">
            {q.data.students.map((s) => (
              <li key={s.id} className="flex gap-3 px-3 py-2 text-sm">
                <span className="font-mono text-xs text-muted-foreground">{s.registerNumber}</span>
                {s.fullName}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
