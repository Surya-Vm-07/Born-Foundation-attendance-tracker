"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { Check, Loader2, Paperclip, X } from "lucide-react";
import type { QueueClaim } from "@/lib/data/claims";
import { api } from "@/lib/fetcher";
import { CLAIM_LABEL } from "@/lib/leave/rules";
import { formatDate } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { Alert, Card, CardContent, EmptyState, Input, Textarea } from "@/components/ui/primitives";
import { ClaimStatusBadge } from "./status";

/**
 * Faculty verification (mode="verify") and coordinator decision (mode="decide").
 * Optimistic UI: a handled claim leaves the list immediately and comes back with
 * an error message if the server refuses.
 */
export function ClaimReviewList({ claims, mode }: { claims: QueueClaim[]; mode: "verify" | "decide" }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const visible = claims.filter((c) => !hidden.has(c.id));
  if (visible.length === 0) return <EmptyState title="Nothing waiting">All claims in this queue have been handled.</EmptyState>;
  return (
    <div className="flex flex-col gap-3">
      {visible.map((c) => (
        <ClaimCard
          key={c.id}
          claim={c}
          mode={mode}
          error={errors[c.id]}
          onOptimistic={() => setHidden((h) => new Set(h).add(c.id))}
          onRollback={(msg) => {
            setHidden((h) => {
              const n = new Set(h);
              n.delete(c.id);
              return n;
            });
            setErrors((e) => ({ ...e, [c.id]: msg }));
          }}
          onDone={() => router.refresh()}
        />
      ))}
    </div>
  );
}

function ClaimCard({
  claim: c,
  mode,
  error,
  onOptimistic,
  onRollback,
  onDone,
}: {
  claim: QueueClaim;
  mode: "verify" | "decide";
  error?: string;
  onOptimistic: () => void;
  onRollback: (m: string) => void;
  onDone: () => void;
}) {
  const [periods, setPeriods] = useState(String(c.periodsEngaged ?? c.absentInRange));
  const [remarks, setRemarks] = useState("");
  const m = useMutation({
    mutationFn: (v: { url: string; json: unknown }) => api(v.url, { method: "POST", json: v.json }),
    onMutate: onOptimistic,
    onError: (e: Error) => onRollback(e.message),
    onSuccess: onDone,
  });

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-4 sm:pt-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-semibold">
              {c.studentName} <span className="font-mono text-xs text-muted-foreground">{c.registerNumber}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              {CLAIM_LABEL[c.claimType]} · {formatDate(c.startDate)} – {formatDate(c.endDate)}
              {c.batchName ? ` · ${c.batchName}` : ""}
            </p>
          </div>
          <ClaimStatusBadge status={c.status} />
        </div>
        <p className="text-sm">{c.reason}</p>
        <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted p-3 text-xs sm:grid-cols-4 tabular">
          <div>
            <dt className="text-muted-foreground">Periods held in range</dt>
            <dd className="text-base font-semibold">{c.periodsInRange}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Absent in range</dt>
            <dd className="text-base font-semibold">{c.absentInRange}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Effective now</dt>
            <dd className="text-base font-semibold">{c.currentPct}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">If approved</dt>
            <dd className="text-base font-semibold">{c.projectedPct}</dd>
          </div>
        </dl>
        {c.verifiedBy ? (
          <p className="text-xs text-muted-foreground">
            Verified by {c.verifiedBy}: {c.periodsEngaged} periods engaged{c.facultyRemarks ? ` — “${c.facultyRemarks}”` : ""}
          </p>
        ) : null}
        {c.hasAttachment ? (
          <a href={`/api/claims/${c.id}/attachment`} className="flex w-fit items-center gap-1 text-sm text-brand-accent underline">
            <Paperclip className="size-4" /> View attachment
          </a>
        ) : (
          <p className="text-xs text-muted-foreground">No attachment.</p>
        )}

        {mode === "verify" ? (
          <form
            className="grid gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate({ url: `/api/claims/${c.id}/verify`, json: { periodsEngaged: Number(periods), remarks: remarks || undefined } });
            }}
          >
            <label className="text-xs font-medium">
              Periods engaged
              <Input type="number" min={0} max={c.periodsInRange} value={periods} onChange={(e) => setPeriods(e.target.value)} required />
            </label>
            <label className="text-xs font-medium">
              Remarks (optional)
              <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} />
            </label>
            <Button type="submit" disabled={m.isPending}>
              {m.isPending ? <Loader2 className="animate-spin" /> : <Check />} Verify
            </Button>
          </form>
        ) : (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
              m.mutate({ url: `/api/claims/${c.id}/decide`, json: { decision, remarks } });
            }}
          >
            <Textarea placeholder="Remarks for the student and guardian (required)" value={remarks} onChange={(e) => setRemarks(e.target.value)} required minLength={3} maxLength={500} className="min-h-16" />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" name="decision" value="APPROVE" disabled={m.isPending || c.status !== "FACULTY_VERIFIED"} title={c.status !== "FACULTY_VERIFIED" ? "Needs faculty verification first" : undefined}>
                <Check /> Approve
              </Button>
              <Button type="submit" name="decision" value="REJECT" variant="destructive" disabled={m.isPending}>
                <X /> Reject
              </Button>
            </div>
          </form>
        )}
        {error ? <Alert tone="critical">{error}</Alert> : null}
      </CardContent>
    </Card>
  );
}
