import Link from "next/link";
import { LogOut, Menu, UserRound } from "lucide-react";
import type { AppSession } from "@/lib/auth/session";
import { NAV } from "./nav";
import { BottomNav, SideNav } from "./shell-nav";
import { BrandMark } from "./brand";

const ROLE_LABEL = { ADMIN: "Program Coordinator", FACULTY: "Faculty", STUDENT: "Student", PARENT: "Parent / Guardian" } as const;

export function AppShell({ session, children }: { session: AppSession; children: React.ReactNode }) {
  const items = NAV[session.role];
  const primary = items.filter((i) => i.primary).slice(0, 5);
  const overflow = items.filter((i) => !primary.includes(i));
  return (
    <div className="min-h-dvh">
      <header className="no-print sticky top-0 z-30 border-b bg-brand text-brand-foreground">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
          <BrandMark />
          <div className="flex items-center gap-1">
            {overflow.length > 0 ? (
              <details className="relative lg:hidden">
                <summary className="flex size-11 cursor-pointer list-none items-center justify-center rounded-md hover:bg-white/10" aria-label="More pages">
                  <Menu className="size-5" />
                </summary>
                <div className="absolute right-0 mt-2 w-56 rounded-lg border bg-card p-2 text-card-foreground shadow-lg">
                  <SideNav items={overflow} />
                </div>
              </details>
            ) : null}
            <Link href="/account" className="hidden items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-white/10 sm:flex">
              <UserRound className="size-4" aria-hidden />
              <span className="max-w-40 truncate">{session.name}</span>
            </Link>
            <Link href="/account" className="flex size-11 items-center justify-center rounded-md hover:bg-white/10 sm:hidden" aria-label="Account">
              <UserRound className="size-5" />
            </Link>
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="flex size-11 items-center justify-center rounded-md hover:bg-white/10" aria-label="Sign out" title="Sign out">
                <LogOut className="size-5" />
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4">
        <aside className="no-print sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-56 shrink-0 flex-col overflow-y-auto py-5 lg:flex">
          <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{ROLE_LABEL[session.role]}</p>
          <SideNav items={items} />
        </aside>
        <main id="main" className="min-w-0 flex-1 py-5 pb-28 lg:pb-10">
          {children}
        </main>
      </div>
      <BottomNav items={primary} all={items} />
    </div>
  );
}
