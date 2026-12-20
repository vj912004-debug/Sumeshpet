import Decimal from "decimal.js";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { postVoucher, cancelVouchersFor } from "./accounts";
import { notifyRole, notifyUser } from "./notify";
import { addDays, isoDate, todayIst } from "@/lib/dates";
import { fyRange } from "@/lib/fy";
import {
  ATTENDANCE_STATUS, DEPARTMENTS, LEAVE_TYPES, computePay, defaultStatus, leaveDays, leaveEntitlement, payrollJournalLines,
  periodDates, periodLabel, summariseMonth,
} from "@/lib/people";
import { BusinessError, type ServiceCtx, type Tx } from "./types";

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const money = (v: string | undefined, field: string) => {
  const s = (v ?? "0").trim() || "0";
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new BusinessError("Enter amounts in rupees, without commas.", { fieldErrors: { [field]: "Not a valid amount" } });
  return s;
};

export type EmployeeInput = {
  id?: string; code: string; name: string; designation: string; department: string; phone?: string; email?: string;
  joinDate: string; exitDate?: string; dob?: string; gender?: string; pan?: string; uan?: string; esicNo?: string;
  bankName?: string; bankAccount?: string; ifsc?: string; technicianId?: string | null; userId?: string | null; branchId?: string | null;
  basic?: string; hra?: string; conveyance?: string; specialAllowance?: string; siteAllowanceRate?: string; monthlyTds?: string;
  pfApplicable?: boolean; esiApplicable?: boolean; ptApplicable?: boolean; isActive?: boolean;
};

export async function saveEmployee(ctx: ServiceCtx, e: EmployeeInput, tx: Tx, opts: { canSeeSalary: boolean }) {
  const fe: Record<string, string> = {};
  const code = e.code.trim().toUpperCase();
  if (!code) fe.code = "Required";
  if (!e.name.trim()) fe.name = "Required";
  if (!e.designation.trim()) fe.designation = "Required";
  if (!DEPARTMENTS[e.department]) fe.department = "Pick a department";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.joinDate ?? "")) fe.joinDate = "Required";
  if (e.exitDate && e.exitDate < e.joinDate) fe.exitDate = "Before the joining date";
  const pan = (e.pan ?? "").trim().toUpperCase();
  if (pan && !PAN.test(pan)) fe.pan = "PAN is 5 letters, 4 digits, 1 letter";
  const ifsc = (e.ifsc ?? "").trim().toUpperCase();
  if (ifsc && !IFSC.test(ifsc)) fe.ifsc = "IFSC is 11 characters, 5th is zero";
  if (e.uan && !/^\d{12}$/.test(e.uan.trim())) fe.uan = "UAN has 12 digits";
  if (Object.keys(fe).length) throw new BusinessError("Please fix the highlighted fields.", { fieldErrors: fe });
  const dup = await tx.employee.findFirst({ where: { companyId: ctx.companyId, code, ...(e.id ? { NOT: { id: e.id } } : {}) } });
  if (dup) throw new BusinessError(`Employee code ${code} is already used by ${dup.name}.`, { fieldErrors: { code: "Already used" } });
  const existing = e.id ? await tx.employee.findFirst({ where: { id: e.id, companyId: ctx.companyId } }) : null;
  if (e.id && !existing) throw new BusinessError("Employee not found.");

  const salary = opts.canSeeSalary ? {
    basic: money(e.basic, "basic"), hra: money(e.hra, "hra"), conveyance: money(e.conveyance, "conveyance"), specialAllowance: money(e.specialAllowance, "specialAllowance"),
    siteAllowanceRate: money(e.siteAllowanceRate, "siteAllowanceRate"), monthlyTds: money(e.monthlyTds, "monthlyTds"),
    pfApplicable: e.pfApplicable ?? true, esiApplicable: e.esiApplicable ?? true, ptApplicable: e.ptApplicable ?? true,
  } : {};
  const data = {
    code, name: e.name.trim(), designation: e.designation.trim(), department: e.department, phone: e.phone?.trim() || null, email: e.email?.trim() || null,
    joinDate: day(e.joinDate), exitDate: e.exitDate ? day(e.exitDate) : null, dob: e.dob ? day(e.dob) : null, gender: e.gender || null,
    pan: pan || null, uan: e.uan?.trim() || null, esicNo: e.esicNo?.trim() || null, bankName: e.bankName?.trim() || null, bankAccount: e.bankAccount?.trim() || null, ifsc: ifsc || null,
    technicianId: e.technicianId || null, userId: e.userId || null, branchId: e.branchId ?? ctx.branchId, isActive: e.exitDate ? e.exitDate >= todayIst() : (e.isActive ?? true),
    ...salary,
  };
  const saved = existing
    ? await tx.employee.update({ where: { id: existing.id }, data: { ...data, updatedById: ctx.user?.id } })
    : await tx.employee.create({ data: { ...data, companyId: ctx.companyId, createdById: ctx.user?.id } });
  const snap = (x: Record<string, unknown>) => ({ code: x.code, name: x.name, designation: x.designation, department: x.department, exitDate: x.exitDate ? isoDate(x.exitDate as Date) : null, ...(opts.canSeeSalary ? { basic: String(x.basic), hra: String(x.hra), siteAllowanceRate: String(x.siteAllowanceRate) } : {}) });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: existing ? "update" : "create", entity: "Employee", entityId: saved.id, label: `${code} · ${saved.name}`, before: existing ? snap(existing) : null, after: snap(saved) }, tx as never);
  return saved;
}

// ── Attendance ──────────────────────────────────────────────

async function assertPeriodOpen(tx: Tx, companyId: string, date: string) {
  const run = await tx.payrollRun.findUnique({ where: { companyId_period: { companyId, period: date.slice(0, 7) } } });
  if (run && ["APPROVED", "POSTED"].includes(run.status)) throw new BusinessError(`Payroll for ${periodLabel(run.period)} is ${run.status.toLowerCase()}; attendance for that month is locked.`);
}

export type AttendanceInput = { employeeId: string; date: string; status: string | null; atSite?: boolean; otHours?: string; note?: string };

/** Mark (or clear, with status null) one employee-day. */
export async function setAttendance(ctx: ServiceCtx, a: AttendanceInput, tx: Tx) {
  if (a.status && !ATTENDANCE_STATUS[a.status]) throw new BusinessError("Unknown attendance status.");
  if (a.date > todayIst()) throw new BusinessError("Attendance cannot be marked for a future date.");
  const emp = await tx.employee.findFirst({ where: { id: a.employeeId, companyId: ctx.companyId } });
  if (!emp) throw new BusinessError("Employee not found.");
  if (a.date < isoDate(emp.joinDate)) throw new BusinessError(`${emp.name} joined on ${isoDate(emp.joinDate)}.`);
  await assertPeriodOpen(tx, ctx.companyId, a.date);
  const ot = D(a.otHours || 0);
  if (ot.lt(0) || ot.gt(16)) throw new BusinessError("Overtime must be between 0 and 16 hours.");
  const where = { employeeId_date: { employeeId: emp.id, date: day(a.date) } };
  if (!a.status) { await tx.attendanceDay.deleteMany({ where: { employeeId: emp.id, date: day(a.date) } }); return null; }
  const data = { status: a.status, atSite: !!a.atSite && ["P", "H"].includes(a.status), otHours: ot.toFixed(2), note: a.note?.trim() || null, source: "MANUAL" };
  return tx.attendanceDay.upsert({ where, update: data, create: { ...data, companyId: ctx.companyId, employeeId: emp.id, date: day(a.date), createdById: ctx.user?.id } });
}

/** Mark every active employee without an entry for a date (e.g. "everyone present"). Leaves and weekly offs are kept. */
export async function markAllPresent(ctx: ServiceCtx, date: string, tx: Tx, department?: string) {
  if (date > todayIst()) throw new BusinessError("Attendance cannot be marked for a future date.");
  await assertPeriodOpen(tx, ctx.companyId, date);
  const holidays = new Set((await tx.holiday.findMany({ where: { companyId: ctx.companyId, date: day(date) } })).map((h) => isoDate(h.date)));
  if (defaultStatus(date, holidays)) throw new BusinessError("That day is a weekly off or holiday.");
  const emps = await tx.employee.findMany({ where: { companyId: ctx.companyId, isActive: true, joinDate: { lte: day(date) }, ...(department ? { department } : {}) }, select: { id: true } });
  const marked = new Set((await tx.attendanceDay.findMany({ where: { date: day(date), employeeId: { in: emps.map((e) => e.id) } }, select: { employeeId: true } })).map((m) => m.employeeId));
  const todo = emps.filter((e) => !marked.has(e.id));
  if (todo.length) await tx.attendanceDay.createMany({ data: todo.map((e) => ({ companyId: ctx.companyId, employeeId: e.id, date: day(date), status: "P", createdById: ctx.user?.id })) });
  return { marked: todo.length };
}

/**
 * Technicians' site days from their service visits: every day of a visit that is
 * not already marked absent or on leave becomes present at site.
 */
export async function syncSiteDays(ctx: ServiceCtx, period: string, tx: Tx) {
  const emps = await tx.employee.findMany({ where: { companyId: ctx.companyId, isActive: true, technicianId: { not: null } } });
  if (!emps.length) return { days: 0 };
  const from = `${period}-01`, to = periodDates(period).at(-1)!;
  const visits = await tx.serviceVisit.findMany({ where: { companyId: ctx.companyId, status: { not: "CANCELLED" }, plannedDate: { lte: day(to), gte: day(addDays(from, -10)) } }, select: { plannedDate: true, plannedDays: true, leadTechnicianId: true, technicianIds: true } });
  let n = 0;
  for (const e of emps) {
    const dates = new Set<string>();
    for (const v of visits) {
      if (v.leadTechnicianId !== e.technicianId && !v.technicianIds.includes(e.technicianId!)) continue;
      for (let i = 0; i < Math.max(1, v.plannedDays); i++) { const d = addDays(isoDate(v.plannedDate), i); if (d >= from && d <= to && d <= todayIst()) dates.add(d); }
    }
    for (const d of dates) {
      const cur = await tx.attendanceDay.findUnique({ where: { employeeId_date: { employeeId: e.id, date: day(d) } } });
      if (cur && ["A", "L"].includes(cur.status)) continue;
      if (cur?.atSite) continue;
      await tx.attendanceDay.upsert({ where: { employeeId_date: { employeeId: e.id, date: day(d) } }, update: { atSite: true, status: cur?.status === "H" ? "H" : "P", source: cur ? cur.source : "TECH" }, create: { companyId: ctx.companyId, employeeId: e.id, date: day(d), status: "P", atSite: true, source: "TECH" } });
      n++;
    }
  }
  return { days: n };
}

// ── Holidays ────────────────────────────────────────────────

export async function saveHoliday(ctx: ServiceCtx, h: { date: string; name: string }, tx: Tx) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date) || !h.name.trim()) throw new BusinessError("Enter the date and the holiday name.");
  return tx.holiday.upsert({ where: { companyId_date: { companyId: ctx.companyId, date: day(h.date) } }, update: { name: h.name.trim() }, create: { companyId: ctx.companyId, date: day(h.date), name: h.name.trim() } });
}
export async function deleteHoliday(ctx: ServiceCtx, id: string, tx: Tx) {
  const h = await tx.holiday.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!h) throw new BusinessError("Holiday not found.");
  await assertPeriodOpen(tx, ctx.companyId, isoDate(h.date));
  await tx.holiday.delete({ where: { id } });
}

async function holidaySet(tx: Tx, companyId: string, from: string, to: string) {
  return new Set((await tx.holiday.findMany({ where: { companyId, date: { gte: day(from), lte: day(to) } } })).map((h) => isoDate(h.date)));
}

// ── Leave ───────────────────────────────────────────────────

/** Leave taken and available per type in the financial year of `asOf`. */
export async function leaveBalances(tx: Tx, companyId: string, employeeId: string, asOf = todayIst(), fyStartMonth = 4) {
  const emp = await tx.employee.findFirstOrThrow({ where: { id: employeeId, companyId } });
  const fy = fyRange(day(asOf), fyStartMonth);
  const fyStart = fy.start, fyEnd = fy.end;
  const taken = await tx.leaveRequest.groupBy({ by: ["leaveType", "status"], where: { employeeId, status: { in: ["APPROVED", "PENDING"] }, fromDate: { gte: day(fyStart), lte: day(fyEnd) } }, _sum: { days: true } });
  return Object.entries(LEAVE_TYPES).map(([type, t]) => {
    const entitled = leaveEntitlement(type, fyStart, asOf, isoDate(emp.joinDate));
    const used = D(taken.find((x) => x.leaveType === type && x.status === "APPROVED")?._sum.days).toNumber();
    const pending = D(taken.find((x) => x.leaveType === type && x.status === "PENDING")?._sum.days).toNumber();
    return { type, label: t.label, entitled, used, pending, available: t.perYear ? Math.max(0, entitled - used - pending) : null };
  });
}

export type LeaveInput = { employeeId: string; leaveType: string; fromDate: string; toDate: string; halfDay?: boolean; reason: string };

export async function applyLeave(ctx: ServiceCtx, l: LeaveInput, tx: Tx) {
  if (!LEAVE_TYPES[l.leaveType]) throw new BusinessError("Pick a leave type.", { fieldErrors: { leaveType: "Required" } });
  if (!l.reason.trim()) throw new BusinessError("Give a reason.", { fieldErrors: { reason: "Required" } });
  const emp = await tx.employee.findFirst({ where: { id: l.employeeId, companyId: ctx.companyId } });
  if (!emp) throw new BusinessError("Employee not found.", { fieldErrors: { employeeId: "Pick an employee" } });
  const hol = await holidaySet(tx, ctx.companyId, l.fromDate, l.toDate);
  let days: number;
  try { days = leaveDays(l.fromDate, l.toDate, hol, l.halfDay); } catch (e) { throw new BusinessError((e as Error).message, { fieldErrors: { toDate: (e as Error).message } }); }
  if (!days) throw new BusinessError("Those dates are all weekly offs or holidays.");
  const overlap = await tx.leaveRequest.findFirst({ where: { employeeId: emp.id, status: { in: ["PENDING", "APPROVED"] }, fromDate: { lte: day(l.toDate) }, toDate: { gte: day(l.fromDate) } } });
  if (overlap) throw new BusinessError(`${emp.name} already has ${LEAVE_TYPES[overlap.leaveType]?.label.toLowerCase()} from ${isoDate(overlap.fromDate)} to ${isoDate(overlap.toDate)}.`);
  if (LEAVE_TYPES[l.leaveType]!.perYear) {
    const bal = (await leaveBalances(tx, ctx.companyId, emp.id, l.fromDate)).find((b) => b.type === l.leaveType)!;
    if ((bal.available ?? 0) < days) throw new BusinessError(`Only ${bal.available} day(s) of ${bal.label.toLowerCase()} are available. Apply the rest as leave without pay.`, { fieldErrors: { leaveType: "Not enough balance" } });
  }
  const req = await tx.leaveRequest.create({ data: { companyId: ctx.companyId, employeeId: emp.id, leaveType: l.leaveType, fromDate: day(l.fromDate), toDate: day(l.toDate), halfDay: !!l.halfDay, days: String(days), reason: l.reason.trim(), createdById: ctx.user?.id } });
  await notifyRole(tx, ctx.companyId, "accounts", { title: `Leave request: ${emp.name}`, body: `${LEAVE_TYPES[l.leaveType]!.label}, ${days} day(s) from ${l.fromDate}`, href: `/people/attendance?tab=leave`, entity: "LeaveRequest", entityId: req.id, kind: "attention" });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "LeaveRequest", entityId: req.id, label: `Leave · ${emp.name}`, after: { type: l.leaveType, from: l.fromDate, to: l.toDate, days } }, tx as never);
  return req;
}

export async function decideLeave(ctx: ServiceCtx, id: string, approve: boolean, note: string | undefined, tx: Tx) {
  const req = await tx.leaveRequest.findFirst({ where: { id, companyId: ctx.companyId }, include: { employee: true } });
  if (!req) throw new BusinessError("Leave request not found.");
  if (req.status !== "PENDING") throw new BusinessError(`This request is already ${req.status.toLowerCase()}.`);
  if (!approve && !note?.trim()) throw new BusinessError("Say why the leave is rejected.");
  const from = isoDate(req.fromDate), to = isoDate(req.toDate);
  if (approve) {
    await assertPeriodOpen(tx, ctx.companyId, from);
    await assertPeriodOpen(tx, ctx.companyId, to);
    const hol = await holidaySet(tx, ctx.companyId, from, to);
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (defaultStatus(d, hol)) continue;
      const status = req.halfDay ? "H" : "L";
      await tx.attendanceDay.upsert({ where: { employeeId_date: { employeeId: req.employeeId, date: day(d) } }, update: { status, source: "LEAVE", note: LEAVE_TYPES[req.leaveType]?.label }, create: { companyId: ctx.companyId, employeeId: req.employeeId, date: day(d), status, source: "LEAVE", note: LEAVE_TYPES[req.leaveType]?.label } });
    }
  }
  await tx.leaveRequest.update({ where: { id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: ctx.user?.id, decidedByName: ctx.user?.name, decidedAt: new Date(), decisionNote: note?.trim() || null } });
  await tx.notification.updateMany({ where: { entityId: id, readAt: null }, data: { readAt: new Date() } });
  if (req.createdById) await notifyUser(tx, ctx.companyId, req.createdById, { title: `Leave ${approve ? "approved" : "rejected"}: ${req.employee.name}`, body: note || undefined, href: "/people/attendance?tab=leave", kind: approve ? "success" : "overdue", entity: "LeaveRequest", entityId: id });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: approve ? "approve" : "reject", entity: "LeaveRequest", entityId: id, label: `Leave · ${req.employee.name}`, after: { note: note ?? null } }, tx as never);
}

export async function cancelLeave(ctx: ServiceCtx, id: string, tx: Tx) {
  const req = await tx.leaveRequest.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!req) throw new BusinessError("Leave request not found.");
  if (!["PENDING", "APPROVED"].includes(req.status)) throw new BusinessError("Only pending or approved leave can be cancelled.");
  const from = isoDate(req.fromDate), to = isoDate(req.toDate);
  if (req.status === "APPROVED") {
    await assertPeriodOpen(tx, ctx.companyId, from);
    await tx.attendanceDay.deleteMany({ where: { employeeId: req.employeeId, source: "LEAVE", date: { gte: day(from), lte: day(to) } } });
  }
  await tx.leaveRequest.update({ where: { id }, data: { status: "CANCELLED" } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "LeaveRequest", entityId: id, label: "Leave request" }, tx as never);
}

// ── Payroll ─────────────────────────────────────────────────

const LINE_FIELDS = ["basic", "hra", "conveyance", "specialAllowance", "siteAllowance", "otPay", "gross", "pfEmployee", "esiEmployee", "pt", "tds", "otherDeduction", "totalDeductions", "net", "pfEmployer", "epsEmployer", "esiEmployer"] as const;

/**
 * Create or recalculate the draft payroll for a month from attendance, approved
 * leave without pay, site days and each employee's salary structure. Other
 * deductions (advance recovery) already entered on a draft line are kept.
 */
export async function generatePayroll(ctx: ServiceCtx, period: string, tx: Tx) {
  if (!/^\d{4}-\d{2}$/.test(period)) throw new BusinessError("Pick the month.");
  if (period > todayIst().slice(0, 7)) throw new BusinessError("Payroll cannot be run for a future month.");
  let run = await tx.payrollRun.findUnique({ where: { companyId_period: { companyId: ctx.companyId, period } }, include: { lines: true } });
  if (run && run.status !== "DRAFT") throw new BusinessError(`Payroll for ${periodLabel(period)} is ${run.status.toLowerCase()} and cannot be recalculated.`);
  await syncSiteDays(ctx, period, tx);
  const dates = periodDates(period);
  const from = dates[0]!, to = dates.at(-1)!;
  const hol = await holidaySet(tx, ctx.companyId, from, to);
  const emps = await tx.employee.findMany({ where: { companyId: ctx.companyId, joinDate: { lte: day(to) }, OR: [{ exitDate: null }, { exitDate: { gte: day(from) } }] }, orderBy: { code: "asc" } });
  if (!emps.length) throw new BusinessError("No employees were on the rolls in that month.");
  const marks = await tx.attendanceDay.findMany({ where: { companyId: ctx.companyId, date: { gte: day(from), lte: day(to) } } });
  const lop = await tx.leaveRequest.findMany({ where: { companyId: ctx.companyId, leaveType: "LOP", status: "APPROVED", fromDate: { lte: day(to) }, toDate: { gte: day(from) } } });
  const keepOther = new Map(run?.lines.map((l) => [l.employeeId, l.otherDeduction.toString()]) ?? []);

  if (!run) {
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "PR", fyId: ctx.fyId }, tx);
    run = await tx.payrollRun.create({ data: { companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, docNo, period, createdById: ctx.user?.id }, include: { lines: true } });
  }
  await tx.payrollLine.deleteMany({ where: { runId: run.id } });
  let gross = new Decimal(0), ded = new Decimal(0), net = new Decimal(0), employer = new Decimal(0);
  const warnings: string[] = [];
  for (const e of emps) {
    const lopDays = lop.filter((l) => l.employeeId === e.id).reduce((n, l) => {
      let c = 0;
      for (let d = isoDate(l.fromDate); d <= isoDate(l.toDate); d = addDays(d, 1)) if (d >= from && d <= to && !defaultStatus(d, hol)) c += l.halfDay ? 0.5 : 1;
      return n + c;
    }, 0);
    const s = summariseMonth(period, marks.filter((m) => m.employeeId === e.id).map((m) => ({ date: isoDate(m.date), status: m.status, atSite: m.atSite, otHours: m.otHours.toString() })), hol, { lopLeaveDays: lopDays, joinDate: isoDate(e.joinDate), exitDate: e.exitDate ? isoDate(e.exitDate) : undefined });
    let pay;
    try {
      pay = computePay({ basic: e.basic.toString(), hra: e.hra.toString(), conveyance: e.conveyance.toString(), specialAllowance: e.specialAllowance.toString(), siteAllowanceRate: e.siteAllowanceRate.toString(), monthlyTds: e.monthlyTds.toString(), pfApplicable: e.pfApplicable, esiApplicable: e.esiApplicable, ptApplicable: e.ptApplicable }, { daysInMonth: s.daysInMonth, paidDays: s.paidDays, siteDays: s.siteDays, otHours: s.otHours }, keepOther.get(e.id) ?? 0);
    } catch (err) { throw new BusinessError(`${e.code} ${e.name}: ${(err as Error).message}`); }
    const notes = [s.unmarked ? `${s.unmarked} working day(s) not marked (paid as present)` : "", D(e.basic).eq(0) ? "No salary structure" : ""].filter(Boolean);
    if (notes.length) warnings.push(`${e.code} ${e.name}: ${notes.join("; ")}`);
    await tx.payrollLine.create({ data: {
      runId: run.id, employeeId: e.id, empCode: e.code, empName: e.name, department: e.department,
      daysInMonth: s.daysInMonth, paidDays: String(s.paidDays), lopDays: String(s.lopDays), siteDays: s.siteDays, otHours: s.otHours,
      ...Object.fromEntries(LINE_FIELDS.map((f) => [f, pay[f]])), note: notes.join("; ") || null,
    } as never });
    gross = gross.add(pay.gross); ded = ded.add(pay.totalDeductions); net = net.add(pay.net); employer = employer.add(pay.employerCost);
  }
  await tx.payrollRun.update({ where: { id: run.id }, data: { employees: emps.length, gross: gross.toFixed(2), deductions: ded.toFixed(2), net: net.toFixed(2), employerCost: employer.toFixed(2), updatedById: ctx.user?.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "PayrollRun", entityId: run.id, label: `${run.docNo} · ${periodLabel(period)}`, after: { employees: emps.length, gross: gross.toFixed(2), net: net.toFixed(2) } }, tx as never);
  return { id: run.id, warnings };
}

/** Advance recovery or other deduction on one draft line; the line and run totals are recomputed. */
export async function setOtherDeduction(ctx: ServiceCtx, lineId: string, amount: string, note: string | undefined, tx: Tx) {
  const line = await tx.payrollLine.findFirst({ where: { id: lineId, run: { companyId: ctx.companyId } }, include: { run: true, employee: true } });
  if (!line) throw new BusinessError("Payroll line not found.");
  if (line.run.status !== "DRAFT") throw new BusinessError("Only a draft payroll can be changed.");
  const other = D(amount || 0);
  if (other.lt(0)) throw new BusinessError("The deduction cannot be negative.");
  const e = line.employee;
  let pay;
  try {
    pay = computePay({ basic: e.basic.toString(), hra: e.hra.toString(), conveyance: e.conveyance.toString(), specialAllowance: e.specialAllowance.toString(), siteAllowanceRate: e.siteAllowanceRate.toString(), monthlyTds: e.monthlyTds.toString(), pfApplicable: e.pfApplicable, esiApplicable: e.esiApplicable, ptApplicable: e.ptApplicable }, { daysInMonth: line.daysInMonth, paidDays: Number(line.paidDays), siteDays: line.siteDays, otHours: line.otHours.toString() }, other);
  } catch (err) { throw new BusinessError((err as Error).message); }
  await tx.payrollLine.update({ where: { id: line.id }, data: { ...Object.fromEntries(LINE_FIELDS.map((f) => [f, pay[f]])), note: [line.note?.replace(/\s*·?\s*Deduction:.*$/, ""), note?.trim() ? `Deduction: ${note.trim()}` : ""].filter(Boolean).join(" · ") || null } as never });
  await recomputeRunTotals(tx, line.runId);
}

async function recomputeRunTotals(tx: Tx, runId: string) {
  const lines = await tx.payrollLine.findMany({ where: { runId } });
  const sum = (f: (l: (typeof lines)[number]) => Decimal) => lines.reduce((s, l) => s.add(f(l)), new Decimal(0)).toFixed(2);
  await tx.payrollRun.update({ where: { id: runId }, data: { employees: lines.length, gross: sum((l) => D(l.gross)), deductions: sum((l) => D(l.totalDeductions)), net: sum((l) => D(l.net)), employerCost: sum((l) => D(l.gross).add(D(l.pfEmployer)).add(D(l.esiEmployer))) } });
}

export async function approvePayroll(ctx: ServiceCtx, id: string, tx: Tx) {
  const run = await tx.payrollRun.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!run) throw new BusinessError("Payroll run not found.");
  if (run.status !== "DRAFT") throw new BusinessError(`This payroll is already ${run.status.toLowerCase()}.`);
  if (!run.employees) throw new BusinessError("The payroll has no lines. Recalculate it first.");
  await tx.payrollRun.update({ where: { id }, data: { status: "APPROVED", approvedById: ctx.user?.id, approvedByName: ctx.user?.name, approvedAt: new Date() } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "approve", entity: "PayrollRun", entityId: id, label: `${run.docNo} · ${periodLabel(run.period)}`, after: { net: run.net.toString() } }, tx as never);
}

/** Post the salary journal (month end) for an approved payroll. */
export async function postPayroll(ctx: ServiceCtx, id: string, tx: Tx) {
  const run = await tx.payrollRun.findFirst({ where: { id, companyId: ctx.companyId }, include: { lines: true } });
  if (!run) throw new BusinessError("Payroll run not found.");
  if (run.status !== "APPROVED") throw new BusinessError("Approve the payroll before posting it to accounts.");
  const lines = payrollJournalLines(run.lines.map((l) => ({ department: l.department, ...Object.fromEntries(LINE_FIELDS.map((f) => [f, l[f].toString()])), employerCost: "0" }) as never));
  const date = periodDates(run.period).at(-1)!;
  const je = await postVoucher(tx, ctx, { voucherType: "PAYROLL", date, refType: "PR", refId: run.id, refNo: run.docNo, narration: `Salaries for ${periodLabel(run.period)} · ${run.employees} employees`, lines });
  await tx.payrollRun.update({ where: { id }, data: { status: "POSTED", postedAt: new Date(), journalEntryId: je.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "PayrollRun", entityId: id, label: `${run.docNo} posted`, after: { journal: je.docNo } }, tx as never);
  return je;
}

/** Record the salary transfer from the bank: Dr salaries payable, Cr bank. */
export async function markPayrollPaid(ctx: ServiceCtx, id: string, p: { bankAccountId: string; date: string; reference?: string }, tx: Tx) {
  const run = await tx.payrollRun.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!run) throw new BusinessError("Payroll run not found.");
  if (run.status !== "POSTED") throw new BusinessError("Post the payroll to accounts before recording the payment.");
  if (run.paidAt) throw new BusinessError("The salary payment is already recorded.");
  const bank = await tx.ledgerAccount.findFirst({ where: { id: p.bankAccountId, companyId: ctx.companyId, kind: { in: ["BANK", "CASH"] } } });
  if (!bank) throw new BusinessError("Pick the bank account.", { fieldErrors: { bankAccountId: "Required" } });
  const je = await postVoucher(tx, ctx, { voucherType: "PAYMENT", date: p.date, refType: "PR_PAY", refId: run.id, refNo: run.docNo, narration: `Salary transfer ${periodLabel(run.period)}${p.reference ? ` · ${p.reference}` : ""}`, lines: [
    { kind: "SALARY_PAYABLE", debit: D(run.net).toFixed(2), credit: "0.00" },
    { kind: "BANK", accountId: bank.id, debit: "0.00", credit: D(run.net).toFixed(2) },
  ] });
  await tx.payrollRun.update({ where: { id }, data: { paidAt: day(p.date), paymentJournalId: je.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "PayrollRun", entityId: id, label: `${run.docNo} paid`, after: { bank: bank.name, reference: p.reference ?? null } }, tx as never);
}

export async function cancelPayroll(ctx: ServiceCtx, id: string, reason: string, tx: Tx) {
  const run = await tx.payrollRun.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!run) throw new BusinessError("Payroll run not found.");
  if (!reason.trim()) throw new BusinessError("A reason is required to cancel.");
  if (run.paidAt) throw new BusinessError("Salaries are already paid for this run; reverse the payment with a journal first.");
  if (run.status === "CANCELLED") throw new BusinessError("Already cancelled.");
  if (run.status === "POSTED") await cancelVouchersFor(tx, run.id, reason);
  // free the month for a fresh run
  await tx.payrollRun.update({ where: { id }, data: { status: "CANCELLED", note: reason, period: `${run.period}-X${Date.now().toString(36)}` } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "PayrollRun", entityId: id, label: `${run.docNo} · ${periodLabel(run.period)}`, after: { reason } }, tx as never);
}

export { DEPARTMENTS };
