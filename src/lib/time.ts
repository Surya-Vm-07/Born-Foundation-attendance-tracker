/**
 * Asia/Kolkata (IST) calendar helpers.
 *
 * Rules (see ARCHITECTURE.md §5):
 *  - A calendar day is always a "YYYY-MM-DD" string in IST. It is never turned
 *    into a local JS Date, so a server in UTC (Vercel) cannot roll it over at
 *    18:30 IST / 00:00 UTC.
 *  - Day arithmetic is done on UTC epoch days, which has no DST or offset.
 */

export const IST_TZ = "Asia/Kolkata";
export type ISODate = string; // YYYY-MM-DD

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export interface IstNow {
  date: ISODate;
  /** 1 = Monday … 7 = Sunday */
  dayOfWeek: number;
  /** minutes since 00:00 IST */
  minutes: number;
  /** HH:MM (24h) */
  time: string;
}

export function istNow(at: Date = new Date()): IstNow {
  const p = Object.fromEntries(partsFmt.formatToParts(at).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  const hour = Number(p.hour) % 24;
  const minute = Number(p.minute);
  return {
    date,
    dayOfWeek: dayOfWeek(date),
    minutes: hour * 60 + minute,
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

export function isISODate(s: string): boolean {
  if (!ISO_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toEpochDay(d: ISODate): number {
  const [y, m, day] = d.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, day) / 86_400_000);
}

function fromEpochDay(n: number): ISODate {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromEpochDay(toEpochDay(d) + n);
}

/** b - a in days */
export function diffDays(a: ISODate, b: ISODate): number {
  return toEpochDay(b) - toEpochDay(a);
}

/** 1 = Monday … 7 = Sunday */
export function dayOfWeek(d: ISODate): number {
  const js = new Date(toEpochDay(d) * 86_400_000).getUTCDay(); // 0 = Sunday
  return js === 0 ? 7 : js;
}

/** Foundation working days are Monday–Saturday (matches the timetable). */
export function isWorkingDay(d: ISODate): boolean {
  return dayOfWeek(d) <= 6;
}

/** The date `n` working days after `d` (Sundays skipped). */
export function addWorkingDays(d: ISODate, n: number): ISODate {
  let cur = d;
  let left = n;
  while (left > 0) {
    cur = addDays(cur, 1);
    if (isWorkingDay(cur)) left--;
  }
  return cur;
}

export function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function hhmm(t: string): string {
  return t.slice(0, 5);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "2026-12-10" -> "10 Dec 2026" */
export function formatDate(d: ISODate): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

/** Timestamp -> "10 Dec 2026, 14:05 IST" */
export function formatInstant(ts: Date | string): string {
  const at = typeof ts === "string" ? new Date(ts) : ts;
  const n = istNow(at);
  return `${formatDate(n.date)}, ${n.time} IST`;
}
