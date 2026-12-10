"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { claimDeadline, type ClaimType } from "@/lib/leave/rules";
import { formatDate } from "@/lib/time";

export function ClaimForm({ today, termStart }: { today: string; termStart: string }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [type, setType] = useState<ClaimType>("MEDICAL");
  const [end, setEnd] = useState(today);
  const [done, setDone] = useState(false);

  const m = useMutation({
    mutationFn: async (fd: FormData) => {
      const res = await fetch("/api/claims", { method: "POST", body: fd, credentials: "same-origin" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Could not submit the request.");
      return body;
    },
    onSuccess: () => {
      formRef.current?.reset();
      setDone(true);
      router.refresh();
    },
  });

  const deadline = end ? claimDeadline(type, end) : null;

  return (
    <form
      ref={formRef}
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        setDone(false);
        m.mutate(new FormData(e.currentTarget));
      }}
    >
      <Field label="Type" htmlFor="claimType">
        <Select id="claimType" name="claimType" value={type} onChange={(e) => setType(e.target.value as ClaimType)}>
          <option value="MEDICAL">Medical leave</option>
          <option value="PERSONAL">Personal / unforeseen leave</option>
          <option value="CO_CURRICULAR">Co-curricular claim</option>
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="startDate">
          <Input id="startDate" name="startDate" type="date" required min={termStart} defaultValue={today} />
        </Field>
        <Field label="To" htmlFor="endDate">
          <Input id="endDate" name="endDate" type="date" required min={termStart} value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Reason" htmlFor="reason" hint="Minimum 10 characters. For co-curricular claims, name the event and organiser.">
          <Textarea id="reason" name="reason" required minLength={10} maxLength={1000} />
        </Field>
      </div>
      <Field label="Supporting document (optional)" htmlFor="attachment" hint="PDF, PNG or JPEG · max 2 MB">
        <Input id="attachment" name="attachment" type="file" accept="application/pdf,image/png,image/jpeg" className="pt-2" />
      </Field>
      <div className="flex flex-col justify-end gap-2">
        {deadline ? (
          <p className="text-xs text-muted-foreground">
            Must be filed by <strong>{formatDate(deadline)}</strong>
            {deadline < today ? " — this window has already closed." : "."}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={m.isPending}>
          {m.isPending ? <Loader2 className="animate-spin" /> : null} Submit request
        </Button>
      </div>
      <div className="sm:col-span-2" aria-live="polite">
        {m.isError ? <Alert tone="critical">{(m.error as Error).message}</Alert> : null}
        {done ? <Alert tone="safe">Request submitted. Your faculty will verify it next.</Alert> : null}
      </div>
    </form>
  );
}
