import type { Role } from "@/lib/db";

export type IconName =
  | "home"
  | "check"
  | "clock"
  | "calendar"
  | "file"
  | "inbox"
  | "users"
  | "book"
  | "shield"
  | "settings"
  | "list";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** shown in the phone bottom bar (max 5) */
  primary?: boolean;
}

export const NAV: Record<Role, NavItem[]> = {
  ADMIN: [
    { href: "/admin", label: "Dashboard", icon: "home", primary: true },
    { href: "/admin/claims", label: "Claims", icon: "inbox", primary: true },
    { href: "/admin/students", label: "Students", icon: "users", primary: true },
    { href: "/faculty/take", label: "Take attendance", icon: "check", primary: true },
    { href: "/faculty/pending", label: "Pending", icon: "clock" },
    { href: "/faculty/slips", label: "Attendance slips", icon: "file" },
    { href: "/admin/timetable", label: "Timetable", icon: "calendar" },
    { href: "/admin/users", label: "Users", icon: "shield" },
    { href: "/admin/academics", label: "Academics", icon: "book" },
    { href: "/admin/audit", label: "Audit log", icon: "list" },
    { href: "/admin/settings", label: "Settings", icon: "settings", primary: true },
  ],
  FACULTY: [
    { href: "/faculty", label: "Today", icon: "home", primary: true },
    { href: "/faculty/take", label: "Take", icon: "check", primary: true },
    { href: "/faculty/pending", label: "Pending", icon: "clock", primary: true },
    { href: "/faculty/timetable", label: "Timetable", icon: "calendar", primary: true },
    { href: "/faculty/slips", label: "Slips", icon: "file", primary: true },
    { href: "/faculty/claims", label: "Verify claims", icon: "inbox" },
  ],
  STUDENT: [
    { href: "/student", label: "Dashboard", icon: "home", primary: true },
    { href: "/student/log", label: "Attendance log", icon: "calendar", primary: true },
    { href: "/student/claims", label: "Leave & claims", icon: "inbox", primary: true },
  ],
  PARENT: [{ href: "/parent", label: "My ward", icon: "home", primary: true }],
};
