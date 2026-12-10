import { z } from "zod";
import { isISODate } from "@/lib/time";

export const uuid = z.uuid({ message: "Invalid identifier." });
export const isoDate = z.string().refine(isISODate, { message: "Date must be YYYY-MM-DD." });
export const period = z.number().int().min(1).max(6);

export const submitAttendanceSchema = z
  .object({
    mode: z.enum(["AUTOMATIC", "MANUAL", "SUBSTITUTE"]),
    date: isoDate,
    batchId: uuid,
    subjectId: uuid,
    periods: z.array(period).min(1, "Select at least one period.").max(6),
    absentStudentIds: z.array(uuid).max(500),
    coTeacherIds: z.array(uuid).max(3).default([]),
    clientRequestId: uuid,
  })
  .strict()
  .refine((v) => new Set(v.periods).size === v.periods.length, { message: "Duplicate period selected.", path: ["periods"] })
  .refine((v) => new Set(v.absentStudentIds).size === v.absentStudentIds.length, { message: "Duplicate student.", path: ["absentStudentIds"] })
  .refine((v) => v.mode !== "SUBSTITUTE" || (v.periods.length === 1 && v.coTeacherIds.length === 0), {
    message: "Substitute mode covers exactly one class with no co-teachers or combined periods.",
    path: ["mode"],
  });
export type SubmitAttendanceInput = z.infer<typeof submitAttendanceSchema>;

export const editAttendanceSchema = z
  .object({
    absentStudentIds: z.array(uuid).max(500),
    reason: z.string().trim().min(5, "Give a reason for the correction (min 5 characters).").max(300),
  })
  .strict();

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(3, "Enter your register number or email.").max(120),
    password: z.string().min(1, "Enter your password.").max(200),
  })
  .strict();

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters.")
  .max(128)
  .regex(/[A-Za-z]/, "Password must contain a letter.")
  .regex(/[0-9]/, "Password must contain a number.");

export const changePasswordSchema = z.object({ current: z.string().min(1).max(200), next: passwordSchema }).strict();

export const claimFormSchema = z.object({
  claimType: z.enum(["MEDICAL", "CO_CURRICULAR", "PERSONAL"]),
  startDate: isoDate,
  endDate: isoDate,
  reason: z.string().trim().min(10, "Describe the reason (min 10 characters).").max(1000),
});

export const verifyClaimSchema = z
  .object({ periodsEngaged: z.number().int().min(0).max(1000), remarks: z.string().trim().max(500).optional() })
  .strict();

export const decideClaimSchema = z
  .object({ decision: z.enum(["APPROVE", "REJECT"]), remarks: z.string().trim().min(3, "Remarks are required.").max(500) })
  .strict();

const regNo = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{3,20}$/, "Register number: 3–20 letters/digits.");
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{10,15}$/, "Phone: 10–15 digits, optional +.")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const createUserSchema = z
  .object({
    role: z.enum(["ADMIN", "FACULTY", "STUDENT", "PARENT"]),
    registerNumber: regNo,
    fullName: z.string().trim().min(2).max(120),
    email: z.email().optional().or(z.literal("").transform(() => undefined)),
    phone,
    guardianPhone: phone,
    department: z.string().trim().max(80).optional(),
    password: passwordSchema,
    batchId: uuid.optional(),
    canSubstitute: z.boolean().default(false),
  })
  .strict();

export const updateUserSchema = z
  .object({
    isActive: z.boolean().optional(),
    canSubstitute: z.boolean().optional(),
    department: z.string().trim().max(80).optional(),
    phone,
    guardianPhone: phone,
    newPassword: passwordSchema.optional(),
  })
  .strict();

export const guardianLinkSchema = z
  .object({ parentId: uuid, studentRegisterNumber: regNo, relation: z.string().trim().min(2).max(40).default("Guardian") })
  .strict();

export const termSchema = z
  .object({ name: z.string().trim().min(3).max(80), startDate: isoDate, endDate: isoDate, isCurrent: z.boolean().default(false) })
  .strict()
  .refine((v) => v.endDate > v.startDate, { message: "End date must be after start date.", path: ["endDate"] });

export const batchSchema = z.object({ name: z.string().trim().min(2).max(80), program: z.string().trim().min(2).max(80), termId: uuid }).strict();

export const subjectSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,16}$/, "Code: 2–16 letters/digits/hyphens."),
    name: z.string().trim().min(2).max(120),
    batchId: uuid,
    credits: z.number().int().min(0).max(20).default(0),
    facultyId: uuid.optional(),
  })
  .strict();

export const enrollmentSchema = z.object({ batchId: uuid, studentRegisterNumbers: z.array(regNo).min(1).max(200) }).strict();

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM.");
export const slotSchema = z
  .object({
    batchId: uuid,
    subjectId: uuid,
    facultyId: uuid,
    dayOfWeek: z.number().int().min(1).max(6),
    periodNumber: period,
    startTime: time,
    endTime: time,
  })
  .strict()
  .refine((v) => v.endTime > v.startTime, { message: "End time must be after start time.", path: ["endTime"] });

export const settingsSchema = z
  .object({
    attendanceEditWindowHours: z.number().int().min(0).max(168),
    pendingLookbackDays: z.number().int().min(1).max(60),
  })
  .strict();
