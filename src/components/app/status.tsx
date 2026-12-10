import { CheckCircle2, AlertTriangle, XCircle, MinusCircle } from "lucide-react";
import type { Band, EffectiveMark } from "@/lib/attendance/calc";
import { cn } from "@/lib/utils";

const BAND = {
  SAFE: { label: "Safe", cls: "bg-safe-soft text-safe border-safe/40", Icon: CheckCircle2 },
  WARNING: { label: "Condonation zone", cls: "bg-warning-soft text-warning border-warning/40", Icon: AlertTriangle },
  CRITICAL: { label: "Ineligible", cls: "bg-critical-soft text-critical border-critical/40", Icon: XCircle },
  NO_DATA: { label: "No classes yet", cls: "bg-muted text-muted-foreground border-border", Icon: MinusCircle },
} as const;

/** Colour is never the only signal: every badge has an icon and a word. */
export function BandBadge({ band, className, short }: { band: Band; className?: string; short?: boolean }) {
  const b = BAND[band];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold", b.cls, className)}>
      <b.Icon className="size-3.5" aria-hidden />
      {short ? (band === "WARNING" ? "Warning" : b.label) : b.label}
    </span>
  );
}

export function bandText(band: Band): string {
  return BAND[band].label;
}

const MARK = {
  P: { cls: "bg-safe-soft text-safe", label: "Present" },
  A: { cls: "bg-critical-soft text-critical", label: "Absent" },
  L: { cls: "bg-leave-soft text-leave", label: "Approved leave" },
} as const;

export function MarkCell({ mark, title }: { mark: EffectiveMark; title?: string }) {
  return (
    <span
      title={title ? `${MARK[mark].label} — ${title}` : MARK[mark].label}
      className={cn("inline-flex size-7 items-center justify-center rounded-md text-xs font-bold", MARK[mark].cls)}
    >
      {mark}
    </span>
  );
}

export function ClaimStatusBadge({ status }: { status: "PENDING" | "FACULTY_VERIFIED" | "APPROVED" | "REJECTED" }) {
  const map = {
    PENDING: ["Awaiting faculty", "bg-muted text-muted-foreground border-border"],
    FACULTY_VERIFIED: ["Awaiting coordinator", "bg-leave-soft text-leave border-leave/40"],
    APPROVED: ["Approved", "bg-safe-soft text-safe border-safe/40"],
    REJECTED: ["Rejected", "bg-critical-soft text-critical border-critical/40"],
  } as const;
  const [label, cls] = map[status];
  return <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold", cls)}>{label}</span>;
}
