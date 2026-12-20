import Decimal from "decimal.js";
import { prisma } from "../db";
import type { CurrentUser } from "../session";
import { can, isFieldHidden } from "@/lib/permissions";
import { periodDates, summariseMonth, LEAVE_TYPES } from "@/lib/people";
import { todayIst } from "@/lib/dates";
import { leaveBalances } from "../services/people";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const n = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0).toNumber();

export const canSeeSalary = (u: CurrentUser) => !isFieldHidden(u.permissions, "Employee", "salary");

export async function listEmployees(user: CurrentUser) {
  const showPay = canSeeSalary(user);
  const rows = await prisma.employee.findMany({ where: { companyId: user.companyId }, orderBy: [{ isActive: "desc" }, { code: "asc" }] });
  const userIds = rows.map((r) => r.userId).filter(Boolean) as string[];
  const techIds = rows.map((r) => r.technicianId).filter(Boolean) as string[];
  const [users, techs] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } }),
    prisma.technician.findMany({ where: { id: { in: techIds } }, select: { id: true, name: true } }),
  ]);
  return rows.map((e) => ({
    id: e.id, code: e.code, name: e.name, designation: e.designation, department: e.department, phone: e.phone, email: e.email,
    joinDate: iso(e.joinDate), exitDate: e.exitDate ? iso(e.exitDate) : null, dob: e.dob ? iso(e.dob) : null, gender: e.gender,
    pan: e.pan, uan: e.uan, esicNo: e.esicNo, bankName: e.bankName, bankAccount: e.bankAccount, ifsc: e.ifsc,
    userId: e.userId, userEmail: users.find((u) => u.id === e.userId)?.email ?? null,
    technicianId: e.technicianId, technicianName: techs.find((t) => t.id === e.technicianId)?.name ?? null,
    pfApplicable: e.pfApplicable, esiApplicable: e.esiApplicable, ptApplicable: e.ptApplicable, isActive: e.isActive,
    salary: showPay ? { basic: e.basic.toString(), hra: e.hra.toString(), conveyance: e.conveyance.toString(), specialAllowance: e.specialAllowance.toString(), siteAllowanceRate: e.siteAllowanceRate.toString(), monthlyTds: e.monthlyTds.toString(), gross: n(e.basic) + n(e.hra) + n(e.conveyance) + n(e.specialAllowance) } : null,
  }));
}
export type EmployeeRow = Awaited<ReturnType<typeof listEmployees>>[number];

/** Pickers for linking an employee to a login and a technician record. */
export async function employeeLinkOptions(companyId: string) {
  const [users, techs] = await Promise.all([
    prisma.user.findMany({ where: { companyId, customerId: null, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    prisma.technician.findMany({ where: { companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { users: users.map((u) => ({ value: u.id, label: `${u.name} · ${u.email}` })), techs: techs.map((t) => ({ value: t.id, label: t.name })) };
}

/** Month grid: one row per employee, one cell per day, with the month summary used by payroll. */
export async function attendanceMonth(companyId: string, period: string, department?: string) {
  const dates = periodDates(period);
  const from = dates[0]!, to = dates.at(-1)!;
  const [emps, marks, holidays, leaves, run] = await Promise.all([
    prisma.employee.findMany({ where: { companyId, joinDate: { lte: day(to) }, OR: [{ exitDate: null }, { exitDate: { gte: day(from) } }], ...(department ? { department } : {}) }, orderBy: [{ department: "asc" }, { code: "asc" }], select: { id: true, code: true, name: true, department: true, designation: true, joinDate: true, exitDate: true, technicianId: true } }),
    prisma.attendanceDay.findMany({ where: { companyId, date: { gte: day(from), lte: day(to) } }, select: { employeeId: true, date: true, status: true, atSite: true, otHours: true, source: true, note: true } }),
    prisma.holiday.findMany({ where: { companyId, date: { gte: day(from), lte: day(to) } }, orderBy: { date: "asc" } }),
    prisma.leaveRequest.findMany({ where: { companyId, status: "APPROVED", leaveType: "LOP", fromDate: { lte: day(to) }, toDate: { gte: day(from) } }, select: { employeeId: true, days: true } }),
    prisma.payrollRun.findUnique({ where: { companyId_period: { companyId, period } }, select: { status: true, docNo: true } }),
  ]);
  const hol = new Set(holidays.map((h) => iso(h.date)));
  const byEmp = new Map<string, typeof marks>();
  for (const m of marks) { const a = byEmp.get(m.employeeId) ?? []; a.push(m); byEmp.set(m.employeeId, a); }
  const rows = emps.map((e) => {
    const ms = byEmp.get(e.id) ?? [];
    const cells: Record<string, { status: string; atSite: boolean; otHours: string; source: string; note: string | null }> = {};
    for (const m of ms) cells[iso(m.date)] = { status: m.status, atSite: m.atSite, otHours: m.otHours.toString(), source: m.source, note: m.note };
    const lop = leaves.filter((l) => l.employeeId === e.id).reduce((s, l) => s + n(l.days), 0);
    const summary = summariseMonth(period, ms.map((m) => ({ date: iso(m.date), status: m.status, atSite: m.atSite, otHours: m.otHours.toString() })), hol, { lopLeaveDays: lop, joinDate: iso(e.joinDate), exitDate: e.exitDate ? iso(e.exitDate) : undefined });
    return { id: e.id, code: e.code, name: e.name, department: e.department, designation: e.designation, isTech: !!e.technicianId, joinDate: iso(e.joinDate), exitDate: e.exitDate ? iso(e.exitDate) : null, cells, summary };
  });
  const locked = !!run && ["APPROVED", "POSTED"].includes(run.status);
  return { period, dates, today: todayIst(), holidays: holidays.map((h) => ({ id: h.id, date: iso(h.date), name: h.name })), rows, locked, run };
}

export async function listLeaves(user: CurrentUser, opts: { status?: string; mine?: boolean } = {}) {
  const own = await prisma.employee.findFirst({ where: { companyId: user.companyId, userId: user.id }, select: { id: true, name: true, code: true } });
  const seeAll = can(user.permissions, "people.attendance", "view");
  const rows = await prisma.leaveRequest.findMany({
    where: { companyId: user.companyId, ...(opts.status ? { status: opts.status } : {}), ...(!seeAll || opts.mine ? { employeeId: own?.id ?? "__none__" } : {}) },
    orderBy: [{ status: "asc" }, { fromDate: "desc" }],
    take: 300,
    include: { employee: { select: { code: true, name: true, department: true, userId: true } } },
  });
  return {
    own, seeAll,
    rows: rows.map((l) => ({ id: l.id, employeeId: l.employeeId, empCode: l.employee.code, empName: l.employee.name, department: l.employee.department, isMine: l.employee.userId === user.id, leaveType: l.leaveType, typeLabel: LEAVE_TYPES[l.leaveType]?.label ?? l.leaveType, fromDate: iso(l.fromDate), toDate: iso(l.toDate), halfDay: l.halfDay, days: n(l.days), reason: l.reason, status: l.status, decidedByName: l.decidedByName, decidedAt: l.decidedAt, decisionNote: l.decisionNote, createdAt: l.createdAt })),
    balances: own ? await leaveBalances(prisma, user.companyId, own.id) : null,
  };
}

export async function employeeBalances(companyId: string, employeeId: string) {
  return leaveBalances(prisma, companyId, employeeId);
}

export async function activeEmployeeOptions(companyId: string) {
  const rows = await prisma.employee.findMany({ where: { companyId, isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, department: true } });
  return rows.map((e) => ({ value: e.id, label: `${e.code} · ${e.name}`, hint: e.department }));
}

export async function listPayrollRuns(companyId: string) {
  const runs = await prisma.payrollRun.findMany({ where: { companyId }, orderBy: { period: "desc" }, take: 36 });
  return runs.map((r) => ({ id: r.id, docNo: r.docNo, period: r.period, status: r.status, employees: r.employees, gross: n(r.gross), deductions: n(r.deductions), net: n(r.net), employerCost: n(r.employerCost), approvedByName: r.approvedByName, postedAt: r.postedAt, paidAt: r.paidAt, journalEntryId: r.journalEntryId, paymentJournalId: r.paymentJournalId }));
}

export async function payrollRun(companyId: string, id: string) {
  const r = await prisma.payrollRun.findFirst({ where: { id, companyId }, include: { lines: { orderBy: [{ department: "asc" }, { empCode: "asc" }] } } });
  if (!r) return null;
  const lines = r.lines.map((l) => ({
    id: l.id, employeeId: l.employeeId, empCode: l.empCode, empName: l.empName, department: l.department, daysInMonth: l.daysInMonth, paidDays: n(l.paidDays), lopDays: n(l.lopDays), siteDays: l.siteDays, otHours: n(l.otHours),
    basic: n(l.basic), hra: n(l.hra), conveyance: n(l.conveyance), specialAllowance: n(l.specialAllowance), siteAllowance: n(l.siteAllowance), otPay: n(l.otPay), gross: n(l.gross),
    pfEmployee: n(l.pfEmployee), esiEmployee: n(l.esiEmployee), pt: n(l.pt), tds: n(l.tds), otherDeduction: n(l.otherDeduction), totalDeductions: n(l.totalDeductions), net: n(l.net),
    pfEmployer: n(l.pfEmployer), epsEmployer: n(l.epsEmployer), esiEmployer: n(l.esiEmployer), note: l.note,
  }));
  const sum = (k: keyof (typeof lines)[number]) => lines.reduce((s, l) => s + (l[k] as number), 0);
  const [journal, payment] = await Promise.all([
    r.journalEntryId ? prisma.journalEntry.findUnique({ where: { id: r.journalEntryId }, select: { id: true, docNo: true } }) : null,
    r.paymentJournalId ? prisma.journalEntry.findUnique({ where: { id: r.paymentJournalId }, select: { id: true, docNo: true } }) : null,
  ]);
  return {
    id: r.id, docNo: r.docNo, period: r.period, status: r.status, note: r.note, approvedByName: r.approvedByName, approvedAt: r.approvedAt, postedAt: r.postedAt, paidAt: r.paidAt,
    journal, payment, lines,
    totals: { gross: sum("gross"), pfEmployee: sum("pfEmployee"), esiEmployee: sum("esiEmployee"), pt: sum("pt"), tds: sum("tds"), otherDeduction: sum("otherDeduction"), totalDeductions: sum("totalDeductions"), net: sum("net"), pfEmployer: sum("pfEmployer"), esiEmployer: sum("esiEmployer") },
  };
}
export type PayrollRunView = NonNullable<Awaited<ReturnType<typeof payrollRun>>>;

/** Payroll statutory register for the period: PF (ECR-style) and ESI columns. */
export async function bankTransferRows(companyId: string, runId: string) {
  const r = await prisma.payrollRun.findFirst({ where: { id: runId, companyId }, include: { lines: { include: { employee: { select: { bankName: true, bankAccount: true, ifsc: true, uan: true, esicNo: true, email: true } } } } } });
  if (!r) return null;
  return { run: r, rows: r.lines.map((l) => ({ code: l.empCode, name: l.empName, bankName: l.employee.bankName ?? "", account: l.employee.bankAccount ?? "", ifsc: l.employee.ifsc ?? "", uan: l.employee.uan ?? "", esic: l.employee.esicNo ?? "", net: n(l.net), gross: n(l.gross), basic: n(l.basic), pfEmployee: n(l.pfEmployee), pfEmployer: n(l.pfEmployer), epsEmployer: n(l.epsEmployer), esiEmployee: n(l.esiEmployee), esiEmployer: n(l.esiEmployer), paidDays: n(l.paidDays) })) };
}

/** Today desk for HR: leave waiting for a decision and the payroll state of last month. */
export async function peopleDesk(user: CurrentUser) {
  if (!can(user.permissions, "people.attendance", "view") && !can(user.permissions, "people.payroll", "view")) return null;
  const today = todayIst();
  const lastPeriod = (() => { const [y, m] = today.split("-").map(Number); const d = new Date(Date.UTC(y!, m! - 2, 1)); return d.toISOString().slice(0, 7); })();
  const [pendingLeave, run, unmarked] = await Promise.all([
    can(user.permissions, "people.attendance", "approve") ? prisma.leaveRequest.findMany({ where: { companyId: user.companyId, status: "PENDING" }, orderBy: { fromDate: "asc" }, take: 8, include: { employee: { select: { name: true, userId: true } } } }) : Promise.resolve([]),
    can(user.permissions, "people.payroll", "view") ? prisma.payrollRun.findUnique({ where: { companyId_period: { companyId: user.companyId, period: lastPeriod } }, select: { id: true, status: true, docNo: true } }) : Promise.resolve(null),
    prisma.employee.count({ where: { companyId: user.companyId, isActive: true, joinDate: { lte: day(today) }, attendance: { none: { date: day(today) } } } }),
  ]);
  return { pendingLeave: pendingLeave.filter((l) => l.employee.userId !== user.id).map((l) => ({ id: l.id, name: l.employee.name, type: l.leaveType, from: iso(l.fromDate), to: iso(l.toDate), days: n(l.days) })), lastPeriod, run, unmarkedToday: unmarked };
}
