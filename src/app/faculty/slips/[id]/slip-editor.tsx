"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/fetcher";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface Rec {
  studentId: string;
  registerNumber: string;
  fullName: string;
  status: "PRESENT" | "ABSENT" | "LEAVE_APPROVED";
}

export function SlipEditor({ sessionId, records, editable }: { sessionId: string; records: Rec[]; editable: boolean }) {
  const router = useRouter();
  const original = new Set(records.filter((r) => r.status === "ABSENT").map((r) => r.studentId));
  const [absent, setAbsent] = useState(original);
  const [reason, setReason] = useState("");
  const changed = records.filter((r) => original.has(r.studentId) !== absent.has(r.studentId)).length;
  const m = useMutation({
    mutationFn: () => api<{ changed: number }>(`/api/attendance/sessions/${sessionId}`, { method: "PATCH", json: { absentStudentIds: [...absent], reason } }),
    onSuccess: () => {
      setReason("");
      router.refresh();
    },
  });

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1.5">
        {records.map((r) => {
          const isAbsent = absent.has(r.studentId);
          const isLeave = r.status === "LEAVE_APPROVED";
          return (
            <li key={r.studentId}>
              <button
                type="button"
                disabled={!editable || isLeave}
                role="switch"
                aria-checked={isAbsent}
                onClick={() =>
                  setAbsent((p) => {
                    const n = new Set(p);
                    if (n.has(r.studentId)) n.delete(r.studentId);
                    else n.add(r.studentId);
                    return n;
                  })
                }
                className={cn(
                  "flex h-14 w-full items-center gap-3 rounded-lg border px-3 text-left text-sm disabled:cursor-default",
                  isAbsent ? "border-critical bg-critical-soft" : "bg-card",
                  original.has(r.studentId) !== isAbsent && "ring-2 ring-warning",
                )}
              >
                <span className={cn("flex size-8 items-center justify-center rounded-full text-xs font-bold", isLeave ? "bg-leave-soft text-leave" : isAbsent ? "bg-critical text-white dark:text-black" : "bg-safe-soft text-safe")}>
                  {isLeave ? "L" : isAbsent ? "A" : "P"}
                </span>
                <span className="font-mono text-xs text-muted-foreground">{r.registerNumber}</span>
                <span className="font-medium">{r.fullName}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {editable ? (
        <form
          className="sticky bottom-16 z-20 -mx-4 flex flex-col gap-2 border-t bg-background/95 px-4 pt-3 pb-safe backdrop-blur lg:bottom-0 lg:mx-0 lg:rounded-lg lg:border"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label={`Reason for correction (${changed} change${changed === 1 ? "" : "s"})`} htmlFor="reason">
            <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={300} required placeholder="e.g. Student arrived late, was marked absent by mistake" />
          </Field>
          {m.isError ? <Alert tone="critical">{(m.error as Error).message}</Alert> : null}
          {m.isSuccess ? <Alert tone="safe">Saved {m.data.changed} change(s). Logged in the audit trail.</Alert> : null}
          <Button type="submit" size="lg" disabled={changed === 0 || reason.trim().length < 5 || m.isPending}>
            {m.isPending ? <Loader2 className="animate-spin" /> : null} Save correction
          </Button>
        </form>
      ) : null}
    </div>
  );
}
