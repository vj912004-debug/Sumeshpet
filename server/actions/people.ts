"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission, requireUser } from "../session";
import { can, isFieldHidden } from "@/lib/permissions";
import { BusinessError } from "../services/types";
import {
  saveEmployee, setAttendance, markAllPresent, syncSiteDays, saveHoliday, deleteHoliday, applyLeave, decideLeave, cancelLeave,
  generatePayroll, setOtherDeduction, approvePayroll, postPayroll, markPayrollPaid, cancelPayroll,
  type EmployeeInput, type AttendanceInput, type LeaveInput,
} from "../services/people";
import { run, serviceCtx, type ActionResult } from "./_util";

const T = { timeout: 30000 };
function refresh(...paths: string[]) { for (const p of ["/today", ...paths]) revalidatePath(p); }

// ── Employees ────────────────────────────────────────────

export async function saveEmployeeAction(input: EmployeeInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("people.employee", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const e = await prisma.$transaction((tx) => saveEmployee(ctx, input, tx, { canSeeSalary: !isFieldHidden(user.permissions, "Employee", "salary") }), T);
    refresh("/people/employees");
    return { id: e.id };
  });
}

// ── Attendance ───────────────────────────────────────────

export async function setAttendanceAction(input: AttendanceInput): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.attendance", "edit");
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => setAttendance(ctx, input, tx), T);
    refresh("/people/attendance");
  });
}

export async function markAllPresentAction(input: { date: string; department?: string }): Promise<ActionResult<{ marked: number }>> {
  return run(async () => {
    const user = await requirePermission("people.attendance", "edit");
    const ctx = await serviceCtx(user);
    const n = await prisma.$transaction((tx) => markAllPresent(ctx, input.date, tx, input.department), T);
    refresh("/people/attendance");
    return { marked: n.marked };
  });
}

export async function syncSiteDaysAction(input: { period: string }): Promise<ActionResult<{ updated: number }>> {
  return run(async () => {
    const user = await requirePermission("people.attendance", "edit");
    const ctx = await serviceCtx(user);
    const n = await prisma.$transaction((tx) => syncSiteDays(ctx, input.period, tx), T);
    refresh("/people/attendance");
    return { updated: n.days };
  });
}

export async function saveHolidayAction(input: { date: string; name: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.attendance", "create");
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => saveHoliday(ctx, input, tx), T);
    refresh("/people/attendance");
  });
}

export async function deleteHolidayAction(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.attendance", "edit");
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => deleteHoliday(ctx, id, tx), T);
    refresh("/people/attendance");
  });
}

// ── Leave ────────────────────────────────────────────────

/** Staff apply for their own leave; HR / managers with attendance rights may apply for anyone. */
export async function applyLeaveAction(input: LeaveInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requireUser();
    const own = await prisma.employee.findFirst({ where: { companyId: user.companyId, userId: user.id }, select: { id: true } });
    if (own?.id !== input.employeeId && !can(user.permissions, "people.attendance", "create")) throw new BusinessError("You can apply for your own leave only.");
    const ctx = await serviceCtx(user);
    const l = await prisma.$transaction((tx) => applyLeave(ctx, input, tx), T);
    refresh("/people/attendance");
    return { id: l.id };
  });
}

export async function decideLeaveAction(input: { id: string; approve: boolean; note?: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.attendance", "approve");
    const ctx = await serviceCtx(user);
    const l = await prisma.leaveRequest.findFirst({ where: { id: input.id, companyId: user.companyId }, include: { employee: { select: { userId: true } } } });
    if (l?.employee.userId === user.id) throw new BusinessError("Someone else must approve your own leave.");
    await prisma.$transaction((tx) => decideLeave(ctx, input.id, input.approve, input.note, tx), T);
    refresh("/people/attendance");
  });
}

export async function cancelLeaveAction(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requireUser();
    const l = await prisma.leaveRequest.findFirst({ where: { id, companyId: user.companyId }, include: { employee: { select: { userId: true } } } });
    if (!l) throw new BusinessError("Leave request not found.");
    if (l.employee.userId !== user.id && !can(user.permissions, "people.attendance", "approve")) throw new BusinessError("You cannot cancel someone else's leave.");
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => cancelLeave(ctx, id, tx), T);
    refresh("/people/attendance");
  });
}

// ── Payroll ──────────────────────────────────────────────

function salaryGate(user: Awaited<ReturnType<typeof requireUser>>) {
  if (isFieldHidden(user.permissions, "Employee", "salary")) throw new BusinessError("Your role cannot see salaries.");
}

export async function generatePayrollAction(input: { period: string }): Promise<ActionResult<{ id: string; warnings: string[] }>> {
  return run(async () => {
    const user = await requirePermission("people.payroll", "create");
    salaryGate(user);
    const ctx = await serviceCtx(user);
    const r = await prisma.$transaction((tx) => generatePayroll(ctx, input.period, tx), { timeout: 60000 });
    refresh("/people/payroll");
    return r;
  });
}

export async function setOtherDeductionAction(input: { lineId: string; amount: string; note?: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.payroll", "edit");
    salaryGate(user);
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => setOtherDeduction(ctx, input.lineId, input.amount, input.note, tx), T);
    refresh("/people/payroll");
  });
}

export async function approvePayrollAction(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.payroll", "approve");
    salaryGate(user);
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => approvePayroll(ctx, id, tx), T);
    refresh("/people/payroll", "/people/attendance");
  });
}

export async function postPayrollAction(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.payroll", "approve");
    salaryGate(user);
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => postPayroll(ctx, id, tx), T);
    refresh("/people/payroll", "/money/ledgers");
  });
}

export async function markPayrollPaidAction(input: { id: string; bankAccountId: string; date: string; reference?: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.payroll", "approve");
    salaryGate(user);
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => markPayrollPaid(ctx, input.id, input, tx), T);
    refresh("/people/payroll", "/money/ledgers");
  });
}

export async function cancelPayrollAction(input: { id: string; reason: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("people.payroll", "cancel");
    salaryGate(user);
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => cancelPayroll(ctx, input.id, input.reason, tx), T);
    refresh("/people/payroll", "/people/attendance", "/money/ledgers");
  });
}
