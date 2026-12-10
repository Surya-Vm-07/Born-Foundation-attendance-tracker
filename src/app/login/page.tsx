import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";
import { BrandMark } from "@/components/app/brand";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  const demo = process.env.SHOW_DEMO_CREDENTIALS === "true";
  return (
    <div className="flex min-h-dvh flex-col bg-brand">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
        <div className="mb-6 text-brand-foreground">
          <BrandMark href="/login" />
        </div>
        <div className="rounded-2xl border bg-card p-6 shadow-xl">
          <h1 className="text-xl font-bold">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Students use their Register Number. Staff and guardians use their ID or email.</p>
          <Suspense fallback={<div className="mt-5 h-72" />}>
            <LoginForm />
          </Suspense>
        </div>
        {demo ? (
          <div className="mt-4 rounded-xl bg-white/10 p-4 text-xs text-brand-foreground">
            <p className="font-semibold">Demo accounts (password <code>BornDemo@2026</code>)</p>
            <p className="mt-1 opacity-90">
              Coordinator <code>ADM001</code> · Faculty <code>FAC001</code>–<code>FAC003</code> · Students <code>BF26SD001</code>–<code>BF26SD020</code> · Guardians{" "}
              <code>PAR003</code>, <code>PAR004</code>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
