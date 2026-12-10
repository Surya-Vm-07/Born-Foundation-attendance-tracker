"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/fetcher";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Alert } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

/** Serialise named controls: checkbox → boolean, type=number / data-number → number, data-list → string[], "" → omitted. */
function serialise(form: HTMLFormElement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.name) continue;
    if (el instanceof HTMLInputElement && el.type === "checkbox") {
      out[el.name] = el.checked;
      continue;
    }
    const v = el.value.trim();
    if (v === "") continue;
    if (el.dataset.list !== undefined) out[el.name] = v.split(/[\s,;]+/).filter(Boolean);
    else if ((el instanceof HTMLInputElement && el.type === "number") || el.dataset.number !== undefined) out[el.name] = Number(v);
    else out[el.name] = v;
  }
  return out;
}

export function JsonForm({
  action,
  method = "POST",
  children,
  submitLabel,
  className,
  successMessage = "Saved.",
  resetOnSuccess = true,
  extra,
}: {
  action: string;
  method?: "POST" | "PATCH" | "PUT" | "DELETE";
  children: React.ReactNode;
  submitLabel: string;
  className?: string;
  successMessage?: string;
  resetOnSuccess?: boolean;
  extra?: Record<string, unknown>;
}) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const m = useMutation({
    mutationFn: (json: unknown) => api(action, { method, json }),
    onSuccess: () => {
      if (resetOnSuccess) ref.current?.reset();
      router.refresh();
    },
  });
  return (
    <form
      ref={ref}
      className={cn("grid gap-3", className)}
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate({ ...serialise(e.currentTarget), ...extra });
      }}
    >
      {children}
      <div className="flex flex-col gap-2 sm:col-span-full">
        <Button type="submit" disabled={m.isPending} className="sm:w-fit">
          {m.isPending ? <Loader2 className="animate-spin" /> : null}
          {submitLabel}
        </Button>
        <div aria-live="polite">
          {m.isError ? <Alert tone="critical">{(m.error as Error).message}</Alert> : null}
          {m.isSuccess ? <Alert tone="safe">{successMessage}</Alert> : null}
        </div>
      </div>
    </form>
  );
}

/** One-click JSON action (toggle, delete, run job). */
export function ActionButton({
  action,
  method = "POST",
  json,
  confirm,
  children,
  ...props
}: { action: string; method?: "POST" | "PATCH" | "PUT" | "DELETE"; json?: unknown; confirm?: string } & Omit<ButtonProps, "onClick">) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => api(action, { method, json: json ?? {} }),
    onSuccess: () => (setErr(null), router.refresh()),
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        {...props}
        disabled={m.isPending || props.disabled}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          m.mutate();
        }}
      >
        {m.isPending ? <Loader2 className="animate-spin" /> : null}
        {children}
      </Button>
      {err ? <span className="text-xs text-critical">{err}</span> : null}
    </span>
  );
}
