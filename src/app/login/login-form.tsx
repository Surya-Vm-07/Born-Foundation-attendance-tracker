"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/fetcher";

export function LoginForm() {
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const next = params.get("next");
      const r = await api<{ redirectTo: string }>(`/api/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`, {
        method: "POST",
        json: { identifier: f.get("identifier"), password: f.get("password") },
      });
      window.location.assign(r.redirectTo);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in. Check your connection.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
      <Field label="Register number or email" htmlFor="identifier">
        <Input id="identifier" name="identifier" autoComplete="username" autoCapitalize="characters" required inputMode="text" />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <div className="min-h-[2.75rem]" aria-live="polite">
        {error ? <Alert tone="critical">{error}</Alert> : null}
      </div>
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : null}
        Sign in
      </Button>
    </form>
  );
}
