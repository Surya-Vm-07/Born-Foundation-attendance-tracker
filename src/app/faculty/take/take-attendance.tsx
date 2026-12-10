"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Clock, Loader2, RotateCcw, Search, UserCheck, UserX, Users } from "lucide-react";
import { api, ApiError } from "@/lib/fetcher";
import { formatDate, addDays } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Alert, Card, CardContent, Field, Input, Select, Skeleton } from "@/components/ui/primitives";
import { Dialog, DialogContent } from "@/components/ui/dialog";

type Mode = "AUTOMATIC" | "MANUAL" | "SUBSTITUTE";

interface Slot {
  slotId: string;
  period: number;
  startTime: string;
  endTime: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  facultyId: string;
  facultyName: string | null;
}
interface AutoSlot extends Slot {
  state: "SUBMITTED" | "PENDING" | "UPCOMING";
  isCurrent: boolean;
  open: boolean;
  submittedBy: string | null;
  sessionId: string | null;
}
interface AutoResp {
  now: { date: string; time: string; dayOfWeek: number };
  slots: AutoSlot[];
  currentSlotId: string | null;
}
interface OptionsResp {
  today: string;
  minDate: string | null;
  batches: { id: string; name: string; termStart: string; subjects: { id: string; code: string; name: string }[] }[];
  periods: { period: number; session: "FORENOON" | "AFTERNOON"; start: string | null; end: string | null }[];
  colleagues: { id: string; name: string }[];
}
interface SubResp {
  allowed: boolean;
  reason?: string;
  date?: string;
  slots: Slot[];
}
interface Student {
  id: string;
  registerNumber: string;
  fullName: string;
}

export interface ClassSelection {
  mode: Mode;
  date: string;
  batchId: string;
  batchName: string;
  subjectId: string;
  subjectLabel: string;
  periods: number[];
  coTeacherIds: string[];
  note?: string;
}

export interface Prefill {
  mode?: Mode;
  date?: string;
  batchId?: string;
  subjectId?: string;
  period?: number;
}

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "AUTOMATIC", label: "Automatic", hint: "Today's timetable" },
  { key: "MANUAL", label: "Manual", hint: "Any date / extra class" },
  { key: "SUBSTITUTE", label: "Substitute", hint: "Colleague's class" },
];

export function TakeAttendance({ prefill }: { prefill: Prefill }) {
  const [sel, setSel] = useState<ClassSelection | null>(null);
  const [done, setDone] = useState<{ sessionIds: string[]; absent: number; total: number; sel: ClassSelection } | null>(null);

  if (done) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
          <CheckCircle2 className="size-12 text-safe" aria-hidden />
          <h2 className="text-lg font-bold">Attendance submitted</h2>
          <p className="text-sm text-muted-foreground">
            {done.sel.batchName} · {done.sel.subjectLabel} · {formatDate(done.sel.date)} · Period {done.sel.periods.join(", ")}
          </p>
          <p className="tabular text-sm">
            <span className="font-semibold text-safe">{done.total - done.absent} present</span> ·{" "}
            <span className="font-semibold text-critical">{done.absent} absent</span>
          </p>
          <div className="mt-2 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            <Button size="lg" onClick={() => (setDone(null), setSel(null))}>
              Take another class
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href={`/faculty/slips/${done.sessionIds[0]}`}>View attendance slip</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }
  if (sel) return <MarkStep sel={sel} onBack={() => setSel(null)} onDone={(r) => setDone({ ...r, sel })} />;
  return <SelectStep prefill={prefill} onContinue={setSel} />;
}

/* ------------------------------------------------------------------ step 1 */

function SelectStep({ prefill, onContinue }: { prefill: Prefill; onContinue: (s: ClassSelection) => void }) {
  const [mode, setMode] = useState<Mode>(prefill.mode ?? "AUTOMATIC");
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Entry mode" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
        {MODES.map((m) => (
          <button
            key={m.key}
            role="tab"
            aria-selected={mode === m.key}
            onClick={() => setMode(m.key)}
            className={cn(
              "flex min-h-14 flex-col items-center justify-center rounded-lg px-2 text-sm font-semibold transition-colors",
              mode === m.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            {m.label}
            <span className="text-[11px] font-normal text-muted-foreground">{m.hint}</span>
          </button>
        ))}
      </div>
      {mode === "AUTOMATIC" ? <AutoPanel onContinue={onContinue} /> : null}
      {mode === "MANUAL" ? <ManualPanel prefill={prefill} onContinue={onContinue} /> : null}
      {mode === "SUBSTITUTE" ? <SubstitutePanel onContinue={onContinue} /> : null}
    </div>
  );
}

function SlotSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[76px]" />
      ))}
    </div>
  );
}

function ContinueBar({ disabled, onClick, label = "Load class roster" }: { disabled: boolean; onClick: () => void; label?: string }) {
  return (
    <div className="sticky bottom-16 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-safe backdrop-blur lg:bottom-0 lg:mx-0 lg:rounded-lg lg:border">
      <Button size="lg" className="w-full" disabled={disabled} onClick={onClick}>
        <Users /> {label}
      </Button>
    </div>
  );
}

function ColleaguePicker({ options, value, onChange }: { options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  if (options.length === 0) return null;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">Co-teachers (optional, up to 3)</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((c) => {
          const on = value.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              disabled={!on && value.length >= 3}
              onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])}
              className={cn("min-h-10 rounded-full border px-3 text-sm disabled:opacity-40", on ? "border-brand bg-brand-soft font-semibold" : "bg-card")}
            >
              {c.name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function AutoPanel({ onContinue }: { onContinue: (s: ClassSelection) => void }) {
  const q = useQuery({ queryKey: ["auto"], queryFn: () => api<AutoResp>("/api/attendance/auto"), refetchInterval: 60_000 });
  const opts = useQuery({ queryKey: ["options"], queryFn: () => api<OptionsResp>("/api/attendance/options") });
  const [picked, setPicked] = useState<string | null>(null);
  const [extra, setExtra] = useState<number[]>([]);
  const [co, setCo] = useState<string[]>([]);

  const slotId = picked ?? q.data?.currentSlotId ?? null;
  const slot = q.data?.slots.find((s) => s.slotId === slotId) ?? null;
  // Extra periods: periods of today that are not already one of my timetabled classes.
  const mine = new Set(q.data?.slots.map((s) => s.period) ?? []);
  const extraChoices = (opts.data?.periods ?? []).filter((p) => slot && p.period !== slot.period && !mine.has(p.period));

  if (q.isPending) return <SlotSkeleton />;
  if (q.isError) return <Alert tone="critical">{(q.error as Error).message}</Alert>;
  const d = q.data;
  return (
    <>
      <p className="text-sm text-muted-foreground">
        <Clock className="mr-1 inline size-4" aria-hidden />
        {formatDate(d.now.date)} · {d.now.time} IST
      </p>
      {d.slots.length === 0 ? (
        <Alert title="No timetabled classes today">Use Manual mode for remedial or extra sessions.</Alert>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Today's classes">
          {d.slots.map((s) => {
            const selected = s.slotId === slotId;
            return (
              <li key={s.slotId}>
                <button
                  type="button"
                  disabled={!s.open}
                  onClick={() => (setPicked(s.slotId), setExtra([]))}
                  aria-pressed={selected}
                  className={cn(
                    "flex min-h-[76px] w-full items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors disabled:cursor-not-allowed",
                    selected ? "border-2 border-brand ring-2 ring-brand/20" : "",
                    !s.open && "opacity-60",
                  )}
                >
                  <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg bg-brand-soft text-brand dark:text-brand-accent">
                    <span className="text-[10px] font-semibold uppercase">Period</span>
                    <span className="text-lg font-bold leading-none">{s.period}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {s.subjectCode} · {s.subjectName}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {s.batchName} · {s.startTime}–{s.endTime}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
                      s.state === "SUBMITTED" ? "bg-safe-soft text-safe" : s.state === "PENDING" ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {s.state === "SUBMITTED" ? "Done" : s.isCurrent ? "Now" : s.state === "PENDING" ? "Pending" : "Later"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {slot && extraChoices.length > 0 ? (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Add extra periods (same subject, same batch)</legend>
          <div className="flex flex-wrap gap-2">
            {extraChoices.map((p) => {
              const on = extra.includes(p.period);
              return (
                <button
                  key={p.period}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setExtra(on ? extra.filter((x) => x !== p.period) : [...extra, p.period])}
                  className={cn("min-h-10 rounded-full border px-3 text-sm", on ? "border-brand bg-brand-soft font-semibold" : "bg-card")}
                >
                  P{p.period}
                  {p.start ? ` · ${p.start}` : ""}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      {slot ? <ColleaguePicker options={opts.data?.colleagues ?? []} value={co} onChange={setCo} /> : null}
      <ContinueBar
        disabled={!slot}
        onClick={() =>
          slot &&
          onContinue({
            mode: "AUTOMATIC",
            date: d.now.date,
            batchId: slot.batchId,
            batchName: slot.batchName,
            subjectId: slot.subjectId,
            subjectLabel: `${slot.subjectCode} · ${slot.subjectName}`,
            periods: [slot.period, ...extra].sort(),
            coTeacherIds: co,
          })
        }
      />
    </>
  );
}

function ManualPanel({ prefill, onContinue }: { prefill: Prefill; onContinue: (s: ClassSelection) => void }) {
  const q = useQuery({ queryKey: ["options"], queryFn: () => api<OptionsResp>("/api/attendance/options") });
  const [dateInput, setDate] = useState(prefill.date ?? "");
  const [batchInput, setBatchId] = useState(prefill.batchId ?? "");
  const [subjectId, setSubjectId] = useState(prefill.subjectId ?? "");
  const [session, setSession] = useState<"FORENOON" | "AFTERNOON">(prefill.period && prefill.period >= 5 ? "AFTERNOON" : "FORENOON");
  const [periods, setPeriods] = useState<number[]>(prefill.period ? [prefill.period] : []);
  const [co, setCo] = useState<string[]>([]);

  // Defaults are derived, not copied into state: today's date, and the only batch if there is just one.
  const date = dateInput || q.data?.today || "";
  const batchId = batchInput || (q.data?.batches.length === 1 ? q.data.batches[0].id : "");

  if (q.isPending) return <SlotSkeleton />;
  if (q.isError) return <Alert tone="critical">{(q.error as Error).message}</Alert>;
  const d = q.data;
  const batch = d.batches.find((b) => b.id === batchId);
  const subject = batch?.subjects.find((s) => s.id === subjectId);
  const minDate = [d.minDate, batch?.termStart].filter(Boolean).sort().reverse()[0] ?? undefined;
  const sessionPeriods = d.periods.filter((p) => p.session === session);

  if (d.batches.length === 0) return <Alert title="No subjects assigned">You are not assigned to any subject in the current term.</Alert>;

  return (
    <>
      <Card>
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2 sm:pt-5">
          <Field label="Date" htmlFor="m-date">
            <Input id="m-date" type="date" value={date} max={d.today} min={minDate} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Batch" htmlFor="m-batch">
            <Select id="m-batch" value={batchId} onChange={(e) => (setBatchId(e.target.value), setSubjectId(""))}>
              <option value="">Select batch</option>
              {d.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject" htmlFor="m-subject">
            <Select id="m-subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={!batch}>
              <option value="">Select subject</option>
              {batch?.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Session</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["FORENOON", "AFTERNOON"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={session === s}
                  onClick={() => (setSession(s), setPeriods([]))}
                  className={cn("min-h-11 rounded-md border text-sm", session === s ? "border-brand bg-brand-soft font-semibold" : "bg-card")}
                >
                  {s === "FORENOON" ? "Forenoon (P1–4)" : "Afternoon (P5–6)"}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-sm font-medium">Period(s)</legend>
            <div className="flex flex-wrap gap-2">
              {sessionPeriods.map((p) => {
                const on = periods.includes(p.period);
                return (
                  <button
                    key={p.period}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPeriods(on ? periods.filter((x) => x !== p.period) : [...periods, p.period].sort())}
                    className={cn("min-h-11 min-w-20 rounded-md border px-3 text-sm", on ? "border-brand bg-brand-soft font-semibold" : "bg-card")}
                  >
                    P{p.period}
                    {p.start ? <span className="block text-[11px] text-muted-foreground">{p.start}–{p.end}</span> : null}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="sm:col-span-2">
            <ColleaguePicker options={d.colleagues} value={co} onChange={setCo} />
          </div>
        </CardContent>
      </Card>
      <ContinueBar
        disabled={!date || !batch || !subject || periods.length === 0}
        onClick={() =>
          batch &&
          subject &&
          onContinue({
            mode: "MANUAL",
            date,
            batchId: batch.id,
            batchName: batch.name,
            subjectId: subject.id,
            subjectLabel: `${subject.code} · ${subject.name}`,
            periods,
            coTeacherIds: co,
          })
        }
      />
    </>
  );
}

function SubstitutePanel({ onContinue }: { onContinue: (s: ClassSelection) => void }) {
  const opts = useQuery({ queryKey: ["options"], queryFn: () => api<OptionsResp>("/api/attendance/options") });
  const today = opts.data?.today;
  const [date, setDate] = useState<string | null>(null);
  const day = date ?? today ?? null;
  const q = useQuery({
    queryKey: ["substitute", day],
    queryFn: () => api<SubResp>(`/api/attendance/substitute?date=${day}`),
    enabled: !!day,
  });
  const [slotId, setSlotId] = useState<string | null>(null);
  const slot = q.data?.slots.find((s) => s.slotId === slotId);

  if (opts.isPending || q.isPending) return <SlotSkeleton />;
  if (q.isError) return <Alert tone="critical">{(q.error as Error).message}</Alert>;
  if (!q.data?.allowed) return <Alert tone="warning" title="Substitute mode unavailable">{q.data?.reason}</Alert>;

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {[today!, addDays(today!, -1)].map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={day === d}
            onClick={() => (setDate(d), setSlotId(null))}
            className={cn("min-h-11 rounded-md border text-sm", day === d ? "border-brand bg-brand-soft font-semibold" : "bg-card")}
          >
            {d === today ? "Today" : "Yesterday"} · {formatDate(d)}
          </button>
        ))}
      </div>
      <Alert>
        Attendance is recorded against the original subject. Your name is logged as the substitute. Substitute entries cover a single class only; combined batches and extra periods are disabled.
      </Alert>
      {q.data.slots.length === 0 ? (
        <Alert>No colleague classes in your department are waiting for attendance on this day.</Alert>
      ) : (
        <ul className="flex flex-col gap-2">
          {q.data.slots.map((s) => (
            <li key={s.slotId}>
              <button
                type="button"
                aria-pressed={s.slotId === slotId}
                onClick={() => setSlotId(s.slotId)}
                className={cn("flex min-h-[76px] w-full items-center gap-3 rounded-xl border bg-card p-3 text-left", s.slotId === slotId && "border-2 border-brand ring-2 ring-brand/20")}
              >
                <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg bg-muted">
                  <span className="text-[10px] font-semibold uppercase">Period</span>
                  <span className="text-lg font-bold leading-none">{s.period}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {s.subjectCode} · {s.subjectName}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {s.batchName} · {s.startTime}–{s.endTime} · for {s.facultyName}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ContinueBar
        disabled={!slot}
        onClick={() =>
          slot &&
          day &&
          onContinue({
            mode: "SUBSTITUTE",
            date: day,
            batchId: slot.batchId,
            batchName: slot.batchName,
            subjectId: slot.subjectId,
            subjectLabel: `${slot.subjectCode} · ${slot.subjectName}`,
            periods: [slot.period],
            coTeacherIds: [],
            note: `Substituting for ${slot.facultyName}`,
          })
        }
      />
    </>
  );
}

/* ------------------------------------------------------------------ step 2 */

function draftKey(sel: ClassSelection) {
  return `bf-draft:${sel.batchId}:${sel.subjectId}:${sel.date}:${sel.periods.join("-")}`;
}

function MarkStep({
  sel,
  onBack,
  onDone,
}: {
  sel: ClassSelection;
  onBack: () => void;
  onDone: (r: { sessionIds: string[]; absent: number; total: number }) => void;
}) {
  const qc = useQueryClient();
  const roster = useQuery({
    queryKey: ["roster", sel.batchId],
    queryFn: () => api<{ students: Student[] }>(`/api/attendance/roster?batchId=${sel.batchId}`),
  });
  const [absent, setAbsent] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      return new Set(JSON.parse(localStorage.getItem(draftKey(sel)) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const [filter, setFilter] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  // One id per attempt: a double tap or network retry is replayed, never duplicated.
  const [requestId] = useState(() => crypto.randomUUID());

  useEffect(() => {
    localStorage.setItem(draftKey(sel), JSON.stringify([...absent]));
  }, [absent, sel]);

  const students = useMemo(() => roster.data?.students ?? [], [roster.data]);
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? students.filter((s) => s.fullName.toLowerCase().includes(f) || s.registerNumber.toLowerCase().includes(f)) : students;
  }, [students, filter]);
  const absentees = students.filter((s) => absent.has(s.id));

  const submit = useMutation({
    mutationFn: () =>
      api<{ sessionIds: string[]; replayed: boolean }>("/api/attendance/sessions", {
        method: "POST",
        json: {
          mode: sel.mode,
          date: sel.date,
          batchId: sel.batchId,
          subjectId: sel.subjectId,
          periods: sel.periods,
          absentStudentIds: [...absent],
          coTeacherIds: sel.coTeacherIds,
          clientRequestId: requestId,
        },
      }),
    onMutate: async () => {
      // Optimistically drop these periods from the Pending queue.
      await qc.cancelQueries({ queryKey: ["pending"] });
      const prev = qc.getQueryData<{ items: { date: string; batchId: string; period: number }[] }>(["pending"]);
      if (prev) {
        qc.setQueryData(["pending"], {
          items: prev.items.filter((i) => !(i.date === sel.date && i.batchId === sel.batchId && sel.periods.includes(i.period))),
        });
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(["pending"], ctx.prev);
    },
    onSuccess: (r) => {
      localStorage.removeItem(draftKey(sel));
      setConfirmOpen(false);
      onDone({ sessionIds: r.sessionIds, absent: absent.size, total: students.length });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["pending"] });
      qc.invalidateQueries({ queryKey: ["auto"] });
      qc.invalidateQueries({ queryKey: ["substitute"] });
    },
  });

  function toggle(id: string) {
    setAbsent((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    if ("vibrate" in navigator) navigator.vibrate?.(10);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="sticky top-14 z-20 -mx-4 border-b bg-background/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={onBack} aria-label="Change class">
            <ArrowLeft className="size-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{sel.subjectLabel}</p>
            <p className="truncate text-xs text-muted-foreground">
              {sel.batchName} · {formatDate(sel.date)} · P{sel.periods.join(", P")} · {sel.mode.toLowerCase()}
              {sel.note ? ` · ${sel.note}` : ""}
            </p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center tabular" aria-live="polite">
          <div className="rounded-lg bg-muted py-1.5">
            <p className="text-[11px] text-muted-foreground">Total</p>
            <p className="text-lg font-bold">{students.length}</p>
          </div>
          <div className="rounded-lg bg-safe-soft py-1.5 text-safe">
            <p className="text-[11px]">Present</p>
            <p className="text-lg font-bold">{students.length - absent.size}</p>
          </div>
          <div className="rounded-lg bg-critical-soft py-1.5 text-critical">
            <p className="text-[11px]">Absent</p>
            <p className="text-lg font-bold">{absent.size}</p>
          </div>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">Everyone starts as present. Tap a student to mark them absent; tap again to undo.</p>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find by name or register no." className="pl-9" aria-label="Filter students" />
        </div>
        <Button variant="outline" className="h-11" onClick={() => setAbsent(new Set())} disabled={absent.size === 0} title="Mark everyone present">
          <RotateCcw /> <span className="hidden sm:inline">Reset</span>
        </Button>
      </div>

      {roster.isPending ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : roster.isError ? (
        <Alert tone="critical">{(roster.error as Error).message}</Alert>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Class roster">
          {shown.map((s) => {
            const isAbsent = absent.has(s.id);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isAbsent}
                  aria-label={`${s.fullName}, ${s.registerNumber}, ${isAbsent ? "absent" : "present"}`}
                  onClick={() => toggle(s.id)}
                  className={cn(
                    "flex h-16 w-full items-center gap-3 rounded-xl border-2 px-3 text-left transition-colors active:scale-[0.99]",
                    isAbsent ? "border-critical bg-critical-soft" : "border-transparent bg-card shadow-sm",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                      isAbsent ? "bg-critical text-white dark:text-black" : "bg-safe-soft text-safe",
                    )}
                    aria-hidden
                  >
                    {isAbsent ? "A" : "P"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate font-semibold", isAbsent && "text-critical")}>{s.fullName}</span>
                    <span className="block font-mono text-xs text-muted-foreground">{s.registerNumber}</span>
                  </span>
                  {isAbsent ? <UserX className="size-5 text-critical" aria-hidden /> : <UserCheck className="size-5 text-safe" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="sticky bottom-16 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-safe backdrop-blur lg:bottom-0 lg:mx-0 lg:rounded-lg lg:border">
        <Button size="lg" className="w-full" disabled={roster.isPending || students.length === 0} onClick={() => (submit.reset(), setConfirmOpen(true))}>
          Next — review {absent.size} absent
        </Button>
      </div>

      <Dialog open={confirmOpen} onOpenChange={(o) => !submit.isPending && setConfirmOpen(o)}>
        <DialogContent
          title="Confirm absentees"
          description={`${sel.batchName} · ${sel.subjectLabel} · ${formatDate(sel.date)} · P${sel.periods.join(", P")}`}
        >
          <div className="flex-1 overflow-y-auto p-4">
            {absentees.length === 0 ? (
              <Alert tone="safe" title="All students present">
                {students.length} of {students.length} will be marked present.
              </Alert>
            ) : (
              <>
                <p className="mb-2 text-sm">
                  <strong className="text-critical">{absentees.length} absent</strong> · {students.length - absentees.length} present. Check each name before submitting.
                </p>
                <ol className="divide-y rounded-lg border">
                  {absentees.map((s, i) => (
                    <li key={s.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                      <span className="w-6 text-right text-muted-foreground tabular">{i + 1}.</span>
                      <span className="font-mono text-xs">{s.registerNumber}</span>
                      <span className="font-medium">{s.fullName}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {submit.isError ? (
              <Alert tone="critical" className="mt-3" title={submit.error instanceof ApiError && submit.error.status === 409 ? "Already submitted" : "Could not submit"}>
                {(submit.error as Error).message}
              </Alert>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 border-t p-4 pb-safe">
            <Button variant="outline" size="lg" onClick={() => setConfirmOpen(false)} disabled={submit.isPending}>
              Back
            </Button>
            <Button size="lg" onClick={() => submit.mutate()} disabled={submit.isPending}>
              {submit.isPending ? <Loader2 className="animate-spin" /> : null}
              Confirm &amp; submit
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
