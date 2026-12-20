import Decimal from "decimal.js";
import { addDays, daysInMonth, diffDays } from "./dates";

/**
 * HR & payroll rules (pure). Statutory values are constants here so they can
 * be changed in one place when the law or the client's policy changes.
 * Attendance statuses: P present · A absent · H half day · L on leave · W weekly off · O holiday.
 */

export const DEPARTMENTS: Record<string, string> = {
  PRODUCTION: "Production", SERVICE: "Service", RENTAL: "Rental", STORES: "Stores",
  PURCHASE: "Purchase", SALES: "Sales", ACCOUNTS: "Accounts", ADMIN: "Admin",
};
/** Department → cost centre for the salary journal (P&L by business line). */
export const DEPT_COST_CENTRE: Record<string, string> = { PRODUCTION: "MFG", STORES: "MFG", PURCHASE: "MFG", SERVICE: "SERVICE", RENTAL: "RENTAL", SALES: "ADMIN", ACCOUNTS: "ADMIN", ADMIN: "ADMIN" };

export const ATTENDANCE_STATUS: Record<string, { label: string; short: string; paid: number }> = {
  P: { label: "Present", short: "P", paid: 1 },
  A: { label: "Absent", short: "A", paid: 0 },
  H: { label: "Half day", short: "½", paid: 0.5 },
  L: { label: "On leave", short: "L", paid: 1 },
  W: { label: "Weekly off", short: "W", paid: 1 },
  O: { label: "Holiday", short: "O", paid: 1 },
};
export const ATTENDANCE_CYCLE = ["P", "A", "H", "L", "W", "O"];

export const LEAVE_TYPES: Record<string, { label: string; perYear: number; accrues: boolean; paid: boolean }> = {
  CL: { label: "Casual leave", perYear: 8, accrues: false, paid: true },
  SL: { label: "Sick leave", perYear: 7, accrues: false, paid: true },
  EL: { label: "Earned leave", perYear: 15, accrues: true, paid: true },
  LOP: { label: "Leave without pay", perYear: 0, accrues: false, paid: false },
};

/** Sunday is the weekly off. */
export const WEEKLY_OFF = [0];

const D = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** All dates of a "yyyy-mm" period. */
export function periodDates(period: string): string[] {
  const first = `${period}-01`;
  return Array.from({ length: daysInMonth(first) }, (_, i) => addDays(first, i));
}

/** The status a day has before anyone marks it: weekly off, holiday, or null (a working day). */
export function defaultStatus(iso: string, holidays: Set<string>): "W" | "O" | null {
  if (holidays.has(iso)) return "O";
  if (WEEKLY_OFF.includes(weekday(iso))) return "W";
  return null;
}

/** Working days of leave between two dates (weekly offs and holidays are not counted). */
export function leaveDays(from: string, to: string, holidays: Set<string>, halfDay = false): number {
  if (to < from) throw new Error("The leave ends before it starts.");
  if (halfDay) {
    if (from !== to) throw new Error("A half day is for one date only.");
    return defaultStatus(from, holidays) ? 0 : 0.5;
  }
  let n = 0;
  for (let i = 0; i <= diffDays(from, to); i++) if (!defaultStatus(addDays(from, i), holidays)) n++;
  return n;
}

/**
 * Leave entitlement to date in a financial year (April start). Earned leave
 * accrues monthly (15/12 = 1.25 a month, completed months); others are credited in full.
 */
export function leaveEntitlement(type: string, fyStart: string, asOf: string, joinDate?: string): number {
  const t = LEAVE_TYPES[type];
  if (!t || !t.perYear) return 0;
  const start = joinDate && joinDate > fyStart ? joinDate : fyStart;
  if (asOf < start) return 0;
  const months = (Number(asOf.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(asOf.slice(5, 7)) - Number(start.slice(5, 7)) + 1;
  const fyMonths = Math.min(12, Math.max(0, months));
  if (t.accrues) return Math.floor(((t.perYear * fyMonths) / 12) * 2) / 2;
  // joiners mid-year get a pro-rata credit, rounded down to half days
  const remaining = joinDate && joinDate > fyStart ? 12 - ((Number(joinDate.slice(0, 4)) - Number(fyStart.slice(0, 4))) * 12 + Number(joinDate.slice(5, 7)) - Number(fyStart.slice(5, 7))) : 12;
  return Math.floor(((t.perYear * Math.min(12, remaining)) / 12) * 2) / 2;
}

export type DayMark = { date: string; status: string; atSite?: boolean; otHours?: Decimal.Value };
export type MonthSummary = {
  daysInMonth: number; present: number; absent: number; halfDays: number; leave: number; weeklyOff: number; holidays: number;
  unmarked: number; siteDays: number; otHours: string; lopDays: number; paidDays: number;
};

/**
 * Attendance for a month. Unmarked working days count as present (policy:
 * attendance is by exception) and are reported so the run can warn. Approved
 * leave without pay is passed in `lopLeaveDays` and is unpaid.
 */
export function summariseMonth(period: string, marks: DayMark[], holidays: Set<string>, opts: { lopLeaveDays?: number; joinDate?: string; exitDate?: string } = {}): MonthSummary {
  const dates = periodDates(period);
  const byDate = new Map(marks.map((m) => [m.date, m]));
  const s: MonthSummary = { daysInMonth: dates.length, present: 0, absent: 0, halfDays: 0, leave: 0, weeklyOff: 0, holidays: 0, unmarked: 0, siteDays: 0, otHours: "0", lopDays: 0, paidDays: 0 };
  let ot = new Decimal(0);
  let notEmployed = 0;
  for (const d of dates) {
    if ((opts.joinDate && d < opts.joinDate) || (opts.exitDate && d > opts.exitDate)) { notEmployed++; continue; }
    const m = byDate.get(d);
    const st = m?.status ?? defaultStatus(d, holidays) ?? null;
    if (m?.atSite && (st === "P" || st === "H")) s.siteDays++;
    if (m?.otHours) ot = ot.add(D(m.otHours));
    switch (st) {
      case "P": s.present++; break;
      case "A": s.absent++; break;
      case "H": s.halfDays++; break;
      case "L": s.leave++; break;
      case "W": s.weeklyOff++; break;
      case "O": s.holidays++; break;
      default: s.unmarked++; s.present++;
    }
  }
  s.otHours = ot.toFixed(2);
  s.lopDays = s.absent + s.halfDays * 0.5 + (opts.lopLeaveDays ?? 0) + notEmployed;
  s.paidDays = Math.max(0, dates.length - s.lopDays);
  return s;
}

// ── Payroll ───────────────────────────────────────────────

export const PAYROLL_RULES = {
  /** EPF wage ceiling; contributions are on basic up to this amount */
  pfWageCeiling: 15000,
  pfEmployeePct: 12,
  pfEmployerPct: 12,
  /** of the employer 12%, 8.33% goes to the pension scheme (EPS) */
  epsPct: 8.33,
  /** ESI applies when the monthly gross (structure) is at most this */
  esiGrossLimit: 21000,
  esiEmployeePct: 0.75,
  esiEmployerPct: 3.25,
  /** Gujarat professional tax: monthly slabs on gross earned */
  ptSlabs: [{ upTo: 11999, tax: 0 }, { upTo: Infinity, tax: 200 }],
  /** overtime at twice the ordinary rate (Factories Act s.59), ordinary rate = basic / 26 days / 8 hours */
  otMultiplier: 2,
  otDaysBasis: 26,
};

export type SalaryStructure = {
  basic: Decimal.Value; hra: Decimal.Value; conveyance: Decimal.Value; specialAllowance: Decimal.Value;
  siteAllowanceRate: Decimal.Value; monthlyTds: Decimal.Value;
  pfApplicable: boolean; esiApplicable: boolean; ptApplicable: boolean;
};

export type PayslipCalc = {
  basic: string; hra: string; conveyance: string; specialAllowance: string; siteAllowance: string; otPay: string; gross: string;
  pfEmployee: string; esiEmployee: string; pt: string; tds: string; otherDeduction: string; totalDeductions: string; net: string;
  pfEmployer: string; epsEmployer: string; esiEmployer: string; employerCost: string;
};

const r0 = (d: Decimal) => d.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
const up0 = (d: Decimal) => d.toDecimalPlaces(0, Decimal.ROUND_UP);

export const structureGross = (s: SalaryStructure) => D(s.basic).add(D(s.hra)).add(D(s.conveyance)).add(D(s.specialAllowance));

export function professionalTax(grossEarned: Decimal.Value): number {
  const g = D(grossEarned).toNumber();
  return PAYROLL_RULES.ptSlabs.find((s) => g <= s.upTo)!.tax;
}

/**
 * One employee's pay for a month. Fixed components are pro-rated by paid days
 * over calendar days; site allowance is per site day; PF on earned basic up to
 * the ceiling; ESI (rounded up to the rupee) when the structure gross is within
 * the limit; Gujarat PT on gross earned; TDS as declared.
 */
export function computePay(s: SalaryStructure, att: { daysInMonth: number; paidDays: number; siteDays: number; otHours: Decimal.Value }, otherDeduction: Decimal.Value = 0): PayslipCalc {
  const R = PAYROLL_RULES;
  const factor = D(att.paidDays).div(att.daysInMonth);
  const basic = r0(D(s.basic).mul(factor));
  const hra = r0(D(s.hra).mul(factor));
  const conveyance = r0(D(s.conveyance).mul(factor));
  const special = r0(D(s.specialAllowance).mul(factor));
  const site = r0(D(s.siteAllowanceRate).mul(att.siteDays));
  const otRate = D(s.basic).div(R.otDaysBasis).div(8).mul(R.otMultiplier);
  const otPay = r0(otRate.mul(D(att.otHours)));
  const gross = basic.add(hra).add(conveyance).add(special).add(site).add(otPay);

  const pfWage = Decimal.min(basic, R.pfWageCeiling);
  const pfEmployee = s.pfApplicable ? r0(pfWage.mul(R.pfEmployeePct).div(100)) : new Decimal(0);
  const pfEmployer = s.pfApplicable ? r0(pfWage.mul(R.pfEmployerPct).div(100)) : new Decimal(0);
  const epsEmployer = s.pfApplicable ? Decimal.min(r0(pfWage.mul(R.epsPct).div(100)), pfEmployer) : new Decimal(0);

  const esiCovered = s.esiApplicable && structureGross(s).lte(R.esiGrossLimit);
  const esiEmployee = esiCovered ? up0(gross.mul(R.esiEmployeePct).div(100)) : new Decimal(0);
  const esiEmployer = esiCovered ? up0(gross.mul(R.esiEmployerPct).div(100)) : new Decimal(0);

  const pt = s.ptApplicable && gross.gt(0) ? new Decimal(professionalTax(gross)) : new Decimal(0);
  const tds = gross.gt(0) ? Decimal.min(D(s.monthlyTds), gross) : new Decimal(0);
  const other = D(otherDeduction);
  const totalDeductions = pfEmployee.add(esiEmployee).add(pt).add(tds).add(other);
  const net = gross.sub(totalDeductions);
  if (net.lt(0)) throw new Error("Deductions are more than the gross pay.");
  const f = (d: Decimal) => d.toFixed(2);
  return {
    basic: f(basic), hra: f(hra), conveyance: f(conveyance), specialAllowance: f(special), siteAllowance: f(site), otPay: f(otPay), gross: f(gross),
    pfEmployee: f(pfEmployee), esiEmployee: f(esiEmployee), pt: f(pt), tds: f(tds), otherDeduction: f(other), totalDeductions: f(totalDeductions), net: f(net),
    pfEmployer: f(pfEmployer), epsEmployer: f(epsEmployer), esiEmployer: f(esiEmployer), employerCost: f(gross.add(pfEmployer).add(esiEmployer)),
  };
}

export type PayLineForJournal = PayslipCalc & { department: string };
type JLine = { kind: string; debit: string; credit: string; costCentre?: string | null; note?: string };

/**
 * Salary journal for a payroll run: Dr salaries and employer contributions by
 * cost centre; Cr net pay, PF, ESI, PT, TDS and staff-advance recoveries.
 */
export function payrollJournalLines(lines: PayLineForJournal[]): JLine[] {
  const byCc = new Map<string, { gross: Decimal; employer: Decimal }>();
  let net = new Decimal(0), pf = new Decimal(0), esi = new Decimal(0), pt = new Decimal(0), tds = new Decimal(0), adv = new Decimal(0);
  for (const l of lines) {
    const cc = DEPT_COST_CENTRE[l.department] ?? "ADMIN";
    const c = byCc.get(cc) ?? { gross: new Decimal(0), employer: new Decimal(0) };
    c.gross = c.gross.add(l.gross);
    c.employer = c.employer.add(l.pfEmployer).add(l.esiEmployer);
    byCc.set(cc, c);
    net = net.add(l.net); pf = pf.add(l.pfEmployee).add(l.pfEmployer); esi = esi.add(l.esiEmployee).add(l.esiEmployer);
    pt = pt.add(l.pt); tds = tds.add(l.tds); adv = adv.add(l.otherDeduction);
  }
  const out: JLine[] = [];
  for (const [cc, c] of [...byCc.entries()].sort()) {
    if (c.gross.gt(0)) out.push({ kind: "SALARY", debit: c.gross.toFixed(2), credit: "0.00", costCentre: cc });
    if (c.employer.gt(0)) out.push({ kind: "EMPLOYER_CONTRIB", debit: c.employer.toFixed(2), credit: "0.00", costCentre: cc });
  }
  const cr = (kind: string, v: Decimal, note?: string) => { if (v.gt(0)) out.push({ kind, debit: "0.00", credit: v.toFixed(2), note }); };
  cr("SALARY_PAYABLE", net, "Net pay");
  cr("PF_PAYABLE", pf, "Employee + employer PF");
  cr("ESI_PAYABLE", esi, "Employee + employer ESI");
  cr("PT_PAYABLE", pt, "Professional tax");
  cr("TDS_SALARY_PAYABLE", tds, "TDS u/s 192");
  cr("STAFF_ADVANCE", adv, "Advance recovered");
  return out;
}

/** "2026-11" → "November 2026". */
export function periodLabel(period: string): string {
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${names[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`;
}
