/**
 * Attendance mathematics — pure, exact, and unit-tested (tests/calc.test.ts).
 *
 * Every threshold comparison is done in integers (`100·attended ≥ 85·conducted`)
 * so 85.0% is never misclassified by floating-point error. Displayed values are
 * TRUNCATED to one decimal (84.96% shows as "84.9%"), so the number shown can
 * never contradict the badge next to it.
 */

export const SAFE_PCT = 85;
export const MIN_PCT = 75;

export type Band = "SAFE" | "WARNING" | "CRITICAL" | "NO_DATA";
export type RawStatus = "PRESENT" | "ABSENT" | "LEAVE_APPROVED";
export type EffectiveMark = "P" | "A" | "L";

export interface Counts {
  conducted: number;
  present: number;
  absent: number; // raw absences NOT covered by approved leave
  leave: number; // absences covered by approved leave/claims (+ raw LEAVE_APPROVED)
}

/** attended for eligibility = present + approved leave */
export function attendedEffective(c: Counts): number {
  return c.present + c.leave;
}

/** ≥ pct? computed exactly. */
export function atLeast(attended: number, conducted: number, pct: number): boolean {
  return attended * 100 >= pct * conducted;
}

export function band(attended: number, conducted: number): Band {
  if (conducted <= 0) return "NO_DATA";
  if (atLeast(attended, conducted, SAFE_PCT)) return "SAFE";
  if (atLeast(attended, conducted, MIN_PCT)) return "WARNING";
  return "CRITICAL";
}

/** Percentage truncated to one decimal, in tenths (e.g. 849 = 84.9%). null when nothing conducted. */
export function pctTenths(attended: number, conducted: number): number | null {
  if (conducted <= 0) return null;
  return Math.floor((attended * 1000) / conducted);
}

export function formatPct(attended: number, conducted: number): string {
  const t = pctTenths(attended, conducted);
  if (t === null) return "—";
  return `${Math.floor(t / 10)}.${t % 10}%`;
}

/**
 * 5-mark attendance slab:
 * 95–100 → 5 | 90–94 → 4 | 85–89 → 3 | 80–84 → 2 | 76–79 → 1 | below 76 → 0.
 * Slab boundaries are lower bounds on the exact percentage (94.7% → 4).
 */
export const MARK_SLABS: ReadonlyArray<{ min: number; marks: number }> = [
  { min: 95, marks: 5 },
  { min: 90, marks: 4 },
  { min: 85, marks: 3 },
  { min: 80, marks: 2 },
  { min: 76, marks: 1 },
];

export function attendanceMarks(attended: number, conducted: number): number {
  if (conducted <= 0) return 0;
  for (const s of MARK_SLABS) if (atLeast(attended, conducted, s.min)) return s.marks;
  return 0;
}

/**
 * Consecutive classes that must be attended to reach `target`%:
 * smallest x ≥ 0 with (A + x) / (C + x) ≥ t  ⇔  x ≥ (t·C − 100·A) / (100 − t).
 */
export function classesNeeded(attended: number, conducted: number, target = SAFE_PCT): number {
  const deficit = target * conducted - 100 * attended;
  if (deficit <= 0) return 0;
  return Math.ceil(deficit / (100 - target));
}

/**
 * Consecutive classes that can be missed while staying ≥ `target`%:
 * largest y ≥ 0 with A / (C + y) ≥ t  ⇔  y ≤ (100·A − t·C) / t.
 */
export function canMiss(attended: number, conducted: number, target = SAFE_PCT): number {
  if (conducted <= 0) return 0;
  const surplus = 100 * attended - target * conducted;
  if (surplus <= 0) return 0;
  return Math.floor(surplus / target);
}

export function effectiveMark(raw: RawStatus, coveredByApprovedLeave: boolean): EffectiveMark {
  if (raw === "PRESENT") return "P";
  if (raw === "LEAVE_APPROVED") return "L";
  return coveredByApprovedLeave ? "L" : "A";
}

export interface DateRange {
  start: string;
  end: string;
}

export function isCovered(date: string, ranges: ReadonlyArray<DateRange>): boolean {
  return ranges.some((r) => date >= r.start && date <= r.end);
}

export function emptyCounts(): Counts {
  return { conducted: 0, present: 0, absent: 0, leave: 0 };
}

export function addMark(c: Counts, m: EffectiveMark): void {
  c.conducted++;
  if (m === "P") c.present++;
  else if (m === "L") c.leave++;
  else c.absent++;
}

export interface SummaryView {
  counts: Counts;
  actualPct: string;
  effectivePct: string;
  band: Band; // on effective attendance
  actualBand: Band; // on physical attendance (claim eligibility)
  marks: number;
  needed: number;
  canMiss: number;
}

export function summarize(c: Counts): SummaryView {
  const eff = attendedEffective(c);
  return {
    counts: c,
    actualPct: formatPct(c.present, c.conducted),
    effectivePct: formatPct(eff, c.conducted),
    band: band(eff, c.conducted),
    actualBand: band(c.present, c.conducted),
    marks: attendanceMarks(eff, c.conducted),
    needed: classesNeeded(eff, c.conducted),
    canMiss: canMiss(eff, c.conducted),
  };
}

/** Trailing run of fully-absent class days (most recent first input not required). */
export interface DayAbsence {
  date: string;
  allAbsent: boolean; // absent in every period that day, none covered by approved leave
}

export function trailingAbsentStreak(days: ReadonlyArray<DayAbsence>): {
  streak: number;
  since: string | null;
  last: string | null;
} {
  const sorted = [...days].sort((a, b) => (a.date < b.date ? 1 : -1));
  let streak = 0;
  let since: string | null = null;
  const last = sorted[0]?.allAbsent ? sorted[0].date : null;
  for (const d of sorted) {
    if (!d.allAbsent) break;
    streak++;
    since = d.date;
  }
  return { streak, since, last };
}

export const ABSENCE_FLAG_DAYS = 14;
