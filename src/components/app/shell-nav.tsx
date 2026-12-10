"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  CalendarDays,
  CheckSquare,
  Clock,
  FileText,
  Home,
  Inbox,
  List,
  Settings,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { IconName, NavItem } from "./nav";
import { cn } from "@/lib/utils";

const ICONS: Record<IconName, LucideIcon> = {
  home: Home,
  check: CheckSquare,
  clock: Clock,
  calendar: CalendarDays,
  file: FileText,
  inbox: Inbox,
  users: Users,
  book: BookOpen,
  shield: ShieldCheck,
  settings: Settings,
  list: List,
};

function isActive(path: string, href: string, all: NavItem[]) {
  if (path === href) return true;
  // longest matching prefix wins, so /faculty does not light up on /faculty/take
  const matches = all.filter((i) => path.startsWith(`${i.href}/`) || path === i.href);
  const best = matches.sort((a, b) => b.href.length - a.href.length)[0];
  return best?.href === href;
}

export function SideNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {items.map((i) => {
        const Icon = ICONS[i.icon];
        const active = isActive(path, i.href, items);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-brand-soft text-brand dark:text-brand-accent" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Phone bottom bar: fixed height (no layout shift), 56px targets, inside the thumb zone. */
export function BottomNav({ items, all }: { items: NavItem[]; all: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((i) => {
          const Icon = ICONS[i.icon];
          const active = isActive(path, i.href, all);
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
                  active ? "text-brand dark:text-brand-accent" : "text-muted-foreground",
                )}
              >
                <Icon className="size-5" aria-hidden />
                <span className="max-w-full truncate px-1">{i.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
