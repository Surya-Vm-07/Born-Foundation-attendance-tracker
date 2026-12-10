import { addDays, addWorkingDays, diffDays, formatDate, type ISODate } from "@/lib/time";
import { atLeast, MIN_PCT, formatPct } from "@/lib/attendance/calc";

export type ClaimType = "MEDICAL" | "CO_CURRICULAR" | "PERSONAL";

export const CLAIM_LABEL: Record<ClaimType, string> = {
  MEDICAL: "Medical leave",
  PERSONAL: "Personal / unforeseen leave",
  CO_CURRICULAR: "Co-curricular claim",
};

/** Unforeseen (medical/personal): 3 calendar days after the last day of leave. */
export const UNFORESEEN_DEADLINE_DAYS = 3;
/** Planned / co-curricular: 10 working days (Mon–Sat) after the event. */
export const PLANNED_DEADLINE_WORKING_DAYS = 10;
export const MAX_RANGE_DAYS = 60;
export const MAX_ADVANCE_DAYS = 30;

export function claimDeadline(type: ClaimType, endDate: ISODate): ISODate {
  return type === "CO_CURRICULAR"
    ? addWorkingDays(endDate, PLANNED_DEADLINE_WORKING_DAYS)
    : addDays(endDate, UNFORESEEN_DEADLINE_DAYS);
}

export interface ClaimCheckInput {
  type: ClaimType;
  startDate: ISODate;
  endDate: ISODate;
  today: ISODate;
  termStart: ISODate;
  /** physical attendance (present only) */
  present: number;
  conducted: number;
}

export type ClaimCheck =
  | { ok: true; deadline: ISODate }
  | { ok: false; code: "LOW_ATTENDANCE" | "DEADLINE_PASSED" | "INVALID_RANGE"; message: string };

/** Eligibility gate shown before the form is even rendered. */
export function claimEligibility(present: number, conducted: number): { eligible: boolean; message?: string } {
  if (conducted > 0 && !atLeast(present, conducted, MIN_PCT)) {
    return {
      eligible: false,
      message: `Your actual attendance is ${formatPct(present, conducted)}, below the ${MIN_PCT}% minimum. Leave and co-curricular claims cannot be submitted until it is restored. Please meet your program coordinator.`,
    };
  }
  return { eligible: true };
}

export function checkClaim(i: ClaimCheckInput): ClaimCheck {
  const gate = claimEligibility(i.present, i.conducted);
  if (!gate.eligible) return { ok: false, code: "LOW_ATTENDANCE", message: gate.message! };

  if (i.endDate < i.startDate) {
    return { ok: false, code: "INVALID_RANGE", message: "End date cannot be before the start date." };
  }
  if (diffDays(i.startDate, i.endDate) > MAX_RANGE_DAYS) {
    return { ok: false, code: "INVALID_RANGE", message: `A single claim can cover at most ${MAX_RANGE_DAYS} days.` };
  }
  if (i.startDate < i.termStart) {
    return { ok: false, code: "INVALID_RANGE", message: `Dates must fall within the current term (from ${formatDate(i.termStart)}).` };
  }
  if (i.type === "MEDICAL" && i.endDate > i.today) {
    return { ok: false, code: "INVALID_RANGE", message: "Medical leave can only be claimed for days that have already passed." };
  }
  if (diffDays(i.today, i.startDate) > MAX_ADVANCE_DAYS) {
    return { ok: false, code: "INVALID_RANGE", message: `Planned leave can be filed at most ${MAX_ADVANCE_DAYS} days in advance.` };
  }

  const deadline = claimDeadline(i.type, i.endDate);
  if (i.today > deadline) {
    const rule =
      i.type === "CO_CURRICULAR"
        ? `within ${PLANNED_DEADLINE_WORKING_DAYS} working days of the event`
        : `within ${UNFORESEEN_DEADLINE_DAYS} days of returning`;
    return {
      ok: false,
      code: "DEADLINE_PASSED",
      message: `Submission window closed on ${formatDate(deadline)}. ${i.type === "CO_CURRICULAR" ? "Co-curricular claims" : "Unforeseen leave"} must be filed ${rule}.`,
    };
  }
  return { ok: true, deadline };
}
