import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { computePay, leaveDays, leaveEntitlement, payrollJournalLines, professionalTax, summariseMonth, defaultStatus, periodDates } from "@/lib/people";
import { tallyParent, tallyXml, xmlEscape } from "@/lib/tally";
import { renderTemplate, missingVars, normaliseMobile, channelsFor, nextRetry } from "@/lib/messaging";
import { normalisePrintSettings, printWarnings, contrastRatio, DEFAULT_PRINT } from "@/lib/print-template";
import { cashFlowForecast, lastMonths, monthlySeries, nextRunAt, pctChange, sameDaysLastMonth } from "@/lib/insights";
import { backupFileName, backupsToPrune, signShareToken, tempPassword, verifyShareToken } from "@/lib/platform";
import { detectImportType, autoMap } from "@/lib/import-specs";
import { parseLooseDate, signedAmount, departmentFrom } from "@/lib/import-parse";

const structure = { basic: "14000", hra: "5600", conveyance: "1600", specialAllowance: "2000", siteAllowanceRate: "350", monthlyTds: "0", pfApplicable: true, esiApplicable: true, ptApplicable: true };

describe("attendance and leave", () => {
  const hol = new Set(["2026-11-08"]); // a Sunday-free holiday in the test month is below
  it("weekly offs and holidays are not working days", () => {
    expect(defaultStatus("2026-11-01", new Set())).toBe("W"); // Sunday
    expect(defaultStatus("2026-11-09", new Set(["2026-11-09"]))).toBe("O");
    expect(defaultStatus("2026-11-10", new Set())).toBeNull();
    expect(periodDates("2026-02")).toHaveLength(28);
  });
  it("leave counts working days only", () => {
    // Mon 9 Nov – Sun 15 Nov 2026 with Wed 11 Nov a holiday → 5 days
    expect(leaveDays("2026-11-09", "2026-11-15", new Set(["2026-11-11"]))).toBe(5);
    expect(leaveDays("2026-11-10", "2026-11-10", hol, true)).toBe(0.5);
    expect(() => leaveDays("2026-11-12", "2026-11-10", hol)).toThrow(/ends before/);
  });
  it("earned leave accrues monthly; casual leave is pro-rata for joiners", () => {
    expect(leaveEntitlement("EL", "2026-04-01", "2026-11-20")).toBe(10); // 8 months × 1.25
    expect(leaveEntitlement("CL", "2026-04-01", "2026-11-20")).toBe(8);
    expect(leaveEntitlement("CL", "2026-04-01", "2026-11-20", "2026-10-01")).toBe(4); // 6 of 12 months
    expect(leaveEntitlement("LOP", "2026-04-01", "2026-11-20")).toBe(0);
  });
  it("summarises a month: absences and half days are unpaid, unmarked days are flagged", () => {
    const s = summariseMonth("2026-11", [
      { date: "2026-11-02", status: "P", atSite: true, otHours: "3" },
      { date: "2026-11-03", status: "A" },
      { date: "2026-11-04", status: "H", atSite: true },
      { date: "2026-11-05", status: "L" },
    ], new Set(), { lopLeaveDays: 1 });
    expect(s.daysInMonth).toBe(30);
    expect(s.absent).toBe(1);
    expect(s.siteDays).toBe(2);
    expect(s.otHours).toBe("3.00");
    expect(s.lopDays).toBe(2.5);
    expect(s.paidDays).toBe(27.5);
    expect(s.weeklyOff).toBe(5);
    expect(s.unmarked).toBeGreaterThan(0);
  });
  it("days before joining are unpaid", () => {
    const s = summariseMonth("2026-11", [], new Set(), { joinDate: "2026-11-16" });
    expect(s.paidDays).toBe(15);
  });
});

describe("payroll", () => {
  it("full month: PF on basic, ESI above the limit is off, Gujarat PT", () => {
    const p = computePay(structure, { daysInMonth: 30, paidDays: 30, siteDays: 0, otHours: 0 });
    expect(p.gross).toBe("23200.00");
    expect(p.pfEmployee).toBe("1680.00"); // 12% of 14,000
    expect(p.pfEmployer).toBe("1680.00");
    expect(p.epsEmployer).toBe("1166.00"); // 8.33% of 14,000
    expect(p.esiEmployee).toBe("0.00"); // structure gross 23,200 > 21,000
    expect(p.pt).toBe("200.00");
    expect(p.net).toBe("21320.00");
    expect(p.employerCost).toBe("24880.00");
  });
  it("PF stops at the wage ceiling", () => {
    const p = computePay({ ...structure, basic: "30000" }, { daysInMonth: 30, paidDays: 30, siteDays: 0, otHours: 0 });
    expect(p.pfEmployee).toBe("1800.00");
    expect(p.epsEmployer).toBe("1250.00");
  });
  it("ESI applies within the limit and rounds up; pay is pro-rated; site allowance and OT added", () => {
    const low = { ...structure, basic: "11000", hra: "4400", conveyance: "1600", specialAllowance: "0" };
    const p = computePay(low, { daysInMonth: 30, paidDays: 27, siteDays: 4, otHours: "6" });
    expect(p.basic).toBe("9900.00");
    expect(p.siteAllowance).toBe("1400.00");
    expect(p.otPay).toBe("635.00"); // 11000/26/8 × 2 × 6 = 634.6
    const gross = new Decimal(p.gross);
    expect(p.esiEmployee).toBe(gross.mul(0.0075).toDecimalPlaces(0, Decimal.ROUND_UP).toFixed(2));
    expect(p.esiEmployer).toBe(gross.mul(0.0325).toDecimalPlaces(0, Decimal.ROUND_UP).toFixed(2));
  });
  it("PT slab and zero pay", () => {
    expect(professionalTax(11999)).toBe(0);
    expect(professionalTax(12000)).toBe(200);
    const p = computePay(structure, { daysInMonth: 30, paidDays: 0, siteDays: 0, otHours: 0 });
    expect(p.net).toBe("0.00");
    expect(p.pt).toBe("0.00");
  });
  it("deductions above gross are refused", () => {
    expect(() => computePay(structure, { daysInMonth: 30, paidDays: 30, siteDays: 0, otHours: 0 }, "50000")).toThrow(/more than the gross/);
  });
  it("salary journal balances and splits by cost centre", () => {
    const a = { ...computePay(structure, { daysInMonth: 30, paidDays: 30, siteDays: 0, otHours: 0 }), department: "PRODUCTION" };
    const b = { ...computePay({ ...structure, siteAllowanceRate: "400" }, { daysInMonth: 30, paidDays: 30, siteDays: 10, otHours: 0 }, "1000"), department: "SERVICE" };
    const lines = payrollJournalLines([a, b]);
    const dr = lines.reduce((s, l) => s.add(l.debit), new Decimal(0));
    const cr = lines.reduce((s, l) => s.add(l.credit), new Decimal(0));
    expect(dr.toFixed(2)).toBe(cr.toFixed(2));
    expect(lines.filter((l) => l.kind === "SALARY").map((l) => l.costCentre)).toEqual(["MFG", "SERVICE"]);
    expect(lines.find((l) => l.kind === "STAFF_ADVANCE")?.credit).toBe("1000.00");
  });
});

describe("tally export", () => {
  it("maps groups and escapes XML", () => {
    expect(tallyParent({ kind: "BANK", group: "ASSET" })).toBe("Bank Accounts");
    expect(tallyParent({ kind: "CGST_OUT", group: "LIABILITY" })).toBe("Duties & Taxes");
    expect(tallyParent({ group: "EXPENSE" })).toBe("Indirect Expenses");
    expect(tallyParent({ group: "ASSET", isParty: "CUSTOMER" })).toBe("Sundry Debtors");
    expect(xmlEscape(`A & B <"x">`)).toBe("A &amp; B &lt;&quot;x&quot;&gt;");
  });
  it("debits are negative and vouchers must balance", () => {
    const xml = tallyXml("Demo Co", [{ name: "Demo Ltd", parent: "Sundry Debtors" }, { name: "Demo Ltd", parent: "Sundry Debtors" }], [
      { type: "SALES", date: "2026-11-05", number: "TI/26-27/0001", party: "Demo Ltd", entries: [{ ledger: "Demo Ltd", debit: "118", credit: "0" }, { ledger: "Sales", debit: "0", credit: "100" }, { ledger: "Output IGST", debit: "0", credit: "18" }] },
    ]);
    expect(xml.match(/<LEDGER NAME="Demo Ltd"/g)).toHaveLength(1);
    expect(xml).toContain("<DATE>20261105</DATE>");
    expect(xml).toContain("<AMOUNT>-118.00</AMOUNT>");
    expect(xml).toContain('VCHTYPE="Sales"');
    expect(() => tallyXml("X", [], [{ type: "JOURNAL", date: "2026-11-05", number: "J1", entries: [{ ledger: "A", debit: "10", credit: "0" }, { ledger: "B", debit: "0", credit: "9" }] }])).toThrow(/does not balance/);
  });
});

describe("messaging", () => {
  it("renders templates and reports missing values", () => {
    expect(renderTemplate("Dear {{customer}}, ₹{{ amount }} {{x}}", { customer: "Demo", amount: 500 })).toBe("Dear Demo, ₹500 {{x}}");
    expect(missingVars("{{a}} {{b}} {{a}}", { a: "1" })).toEqual(["b"]);
  });
  it("normalises Indian mobiles", () => {
    expect(normaliseMobile("098250 12345")).toBe("919825012345");
    expect(normaliseMobile("+91 98250-12345")).toBe("919825012345");
    expect(normaliseMobile("0265 2345678")).toBeNull(); // landline
    expect(normaliseMobile("")).toBeNull();
  });
  it("routes notification kinds by preference and backs off retries", () => {
    expect(channelsFor(null, "approval")).toEqual(["EMAIL"]);
    expect(channelsFor({ approval: { email: false, whatsapp: true } }, "approval")).toEqual(["WHATSAPP"]);
    const t = new Date("2026-11-01T00:00:00Z");
    expect(nextRetry(1, t)?.toISOString()).toBe("2026-11-01T00:02:00.000Z");
    expect(nextRetry(4, t)).toBeNull();
  });
});

describe("print formats", () => {
  it("clamps and validates settings so a bad value cannot break a PDF", () => {
    const p = normalisePrintSettings({ accent: "red", fontSize: 30, margin: 2, headerLines: ["ISO 9001", "", 5], layout: "weird", showBankDetails: false });
    expect(p.accent).toBe(DEFAULT_PRINT.accent);
    expect(p.fontSize).toBe(11);
    expect(p.margin).toBe(18);
    expect(p.headerLines).toEqual(["ISO 9001"]);
    expect(p.layout).toBe("classic");
    expect(p.showBankDetails).toBe(false);
    expect(normalisePrintSettings(null)).toEqual(DEFAULT_PRINT);
  });
  it("warns about unreadable colours", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 0);
    expect(printWarnings(DEFAULT_PRINT)).toEqual([]);
    expect(printWarnings({ ...DEFAULT_PRINT, ink: "#AAAAAA", fontSize: 7 }).length).toBeGreaterThanOrEqual(2);
  });
});

describe("insights", () => {
  it("builds monthly series and changes", () => {
    const months = lastMonths("2026-12-19", 3);
    expect(months).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(monthlySeries([{ date: "2026-11-03", amount: 10 }, { date: "2026-11-30", amount: 5 }, { date: "2025-01-01", amount: 99 }], months).map((m) => m.value)).toEqual(["0.00", "15.00", "0.00"]);
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(5, 0)).toBeNull();
    expect(sameDaysLastMonth("2026-03-31")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("forecasts weekly cash: overdue receivables land in week 1 at the collection rate", () => {
    const f = cashFlowForecast(100000, [
      { date: "2026-12-01", amount: 40000, kind: "in", source: "Receivables" }, // overdue → 20,000 in week 1
      { date: "2026-12-22", amount: 50000, kind: "out", source: "Payables" },
      { date: "2026-12-30", amount: 200000, kind: "out", source: "Payroll" }, // week 2
      { date: "2027-06-01", amount: 1, kind: "in", source: "Far" },
    ], "2026-12-20", 4);
    expect(f.weeks[0]!.inflow).toBe("20000.00");
    expect(f.weeks[0]!.closing).toBe("70000.00");
    expect(f.weeks[1]!.closing).toBe("-130000.00");
    expect(f.goesNegative).toBe(true);
    expect(f.lowest.week).toBe(2);
  });
  it("schedules reports in IST", () => {
    const after = new Date("2026-12-19T10:00:00Z"); // 15:30 IST Saturday
    expect(nextRunAt("DAILY", 8, null, after).toISOString()).toBe("2026-12-20T02:30:00.000Z");
    expect(nextRunAt("WEEKLY", 9, 1, after).toISOString()).toBe("2026-12-21T03:30:00.000Z"); // Monday 09:00 IST
    expect(nextRunAt("MONTHLY", 7, 1, after).toISOString()).toBe("2027-01-01T01:30:00.000Z");
  });
});

describe("platform helpers", () => {
  it("names backups in IST and prunes old ones, keeping weekly and monthly copies", () => {
    expect(backupFileName(new Date("2026-12-19T21:00:00Z"))).toBe("sumesh_erp_20261220_0230.dump");
    const now = new Date("2026-12-20T00:00:00Z");
    const files = Array.from({ length: 60 }, (_, i) => backupFileName(new Date(now.getTime() - i * 86400000 - 3600000)));
    const pruned = backupsToPrune(files, now, { daily: 7, weekly: 2, monthly: 1 });
    expect(pruned.length).toBeGreaterThan(40);
    expect(pruned).not.toContain(files[0]);
    expect(files.length - pruned.length).toBeLessThanOrEqual(7 + 4 + 2); // 7 daily, at most 4 calendar weeks, 2 months
  });
  it("signs and verifies expiring share links", () => {
    const exp = new Date("2026-12-27T00:00:00Z");
    const t = signShareToken("secret", "doc", "abc123", exp);
    expect(verifyShareToken("secret", t, new Date("2026-12-20T00:00:00Z"))).toEqual({ kind: "doc", id: "abc123" });
    expect(verifyShareToken("other", t, new Date("2026-12-20T00:00:00Z"))).toBeNull();
    expect(verifyShareToken("secret", t, new Date("2026-12-28T00:00:00Z"))).toBeNull();
    expect(verifyShareToken("secret", t.replace("abc123", "abc124"), new Date("2026-12-20T00:00:00Z"))).toBeNull();
  });
  it("temporary passwords mix character classes", () => {
    const p = tempPassword();
    expect(p).toHaveLength(12);
    expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/[a-z]/); expect(p).toMatch(/\d/); expect(p).toMatch(/[@#%*]/);
  });
});

describe("STERP import", () => {
  it("detects what an export contains from its headers", () => {
    expect(detectImportType(["Item Code", "Godown", "Closing Qty", "Closing Value"])).toBe("openingStock");
    expect(detectImportType(["Party Name", "Bill No.", "Bill Date", "Due Date", "Pending Amount", "Dr/Cr"], ["receivables", "payables", "customers"])).toBe("receivables");
    expect(detectImportType(["Party Name", "GST No.", "Address", "City", "Pincode"])).toBe("customers");
    expect(detectImportType(["foo", "bar"])).toBeNull();
    expect(autoMap("openingStock", ["Item Code.", "Godown Name", "Cl Qty"])).toEqual({ code: "Item Code.", location: "Godown Name", qty: "Cl Qty" });
  });
  it("reads Indian dates and Dr/Cr amounts", () => {
    expect(parseLooseDate("05-03-2026")).toBe("2026-03-05");
    expect(parseLooseDate("5/3/26")).toBe("2026-03-05");
    expect(parseLooseDate("5-Mar-2026")).toBe("2026-03-05");
    expect(parseLooseDate("2026-03-05")).toBe("2026-03-05");
    expect(parseLooseDate("46086")).toBe("2026-03-05");
    expect(parseLooseDate("31-02-2026")).toBeNull();
    expect(signedAmount("1,23,456.50", "Dr", "Dr")).toBe(123456.5);
    expect(signedAmount("5,000.00 Cr", undefined, "Dr")).toBe(-5000);
    expect(signedAmount("(250)", "", "Cr")).toBe(-250);
    expect(signedAmount("abc", "", "Dr")).toBeNull();
    expect(departmentFrom("service dept")).toBe("SERVICE");
    expect(departmentFrom("")).toBe("ADMIN");
  });
});
