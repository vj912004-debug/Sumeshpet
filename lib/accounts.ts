import Decimal from "decimal.js";

/**
 * Accounting rules (pure): the default chart of accounts, automatic voucher
 * lines for invoices, bills, receipts and payments, balance checks, ageing.
 * Customer and vendor balances sit on the Debtors / Creditors control
 * accounts, with the party on each line.
 */
export type AccountGroup = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
export type CoaEntry = { code: string; name: string; group: AccountGroup; parent?: string; isGroup?: boolean; kind?: string };

export const DEFAULT_COA: CoaEntry[] = [
  { code: "1000", name: "Assets", group: "ASSET", isGroup: true },
  { code: "1100", name: "Current assets", group: "ASSET", parent: "1000", isGroup: true },
  { code: "1110", name: "Cash in hand", group: "ASSET", parent: "1100", kind: "CASH" },
  { code: "1120", name: "Bank accounts", group: "ASSET", parent: "1100", isGroup: true },
  { code: "1130", name: "Sundry debtors", group: "ASSET", parent: "1100", kind: "DEBTORS" },
  { code: "1140", name: "Stock in hand", group: "ASSET", parent: "1100", kind: "STOCK" },
  { code: "1150", name: "Input CGST", group: "ASSET", parent: "1100", kind: "CGST_IN" },
  { code: "1151", name: "Input SGST", group: "ASSET", parent: "1100", kind: "SGST_IN" },
  { code: "1152", name: "Input IGST", group: "ASSET", parent: "1100", kind: "IGST_IN" },
  { code: "1160", name: "TDS receivable", group: "ASSET", parent: "1100", kind: "TDS_RECEIVABLE" },
  { code: "1170", name: "Security deposits & advances", group: "ASSET", parent: "1100" },
  { code: "1171", name: "Staff advances & loans", group: "ASSET", parent: "1100", kind: "STAFF_ADVANCE" },
  { code: "1200", name: "Fixed assets", group: "ASSET", parent: "1000", isGroup: true },
  { code: "1210", name: "Rental fleet", group: "ASSET", parent: "1200", kind: "FLEET" },
  { code: "1220", name: "Plant & machinery", group: "ASSET", parent: "1200" },
  { code: "2000", name: "Liabilities", group: "LIABILITY", isGroup: true },
  { code: "2100", name: "Current liabilities", group: "LIABILITY", parent: "2000", isGroup: true },
  { code: "2110", name: "Sundry creditors", group: "LIABILITY", parent: "2100", kind: "CREDITORS" },
  { code: "2120", name: "Output CGST", group: "LIABILITY", parent: "2100", kind: "CGST_OUT" },
  { code: "2121", name: "Output SGST", group: "LIABILITY", parent: "2100", kind: "SGST_OUT" },
  { code: "2122", name: "Output IGST", group: "LIABILITY", parent: "2100", kind: "IGST_OUT" },
  { code: "2130", name: "TDS payable", group: "LIABILITY", parent: "2100", kind: "TDS_PAYABLE" },
  { code: "2140", name: "Rental security deposits held", group: "LIABILITY", parent: "2100", kind: "DEPOSITS_HELD" },
  { code: "2150", name: "Customer advances", group: "LIABILITY", parent: "2100", kind: "ADVANCES" },
  { code: "2160", name: "Salaries payable", group: "LIABILITY", parent: "2100", kind: "SALARY_PAYABLE" },
  { code: "2161", name: "PF payable", group: "LIABILITY", parent: "2100", kind: "PF_PAYABLE" },
  { code: "2162", name: "ESI payable", group: "LIABILITY", parent: "2100", kind: "ESI_PAYABLE" },
  { code: "2163", name: "Professional tax payable", group: "LIABILITY", parent: "2100", kind: "PT_PAYABLE" },
  { code: "2164", name: "TDS on salary payable", group: "LIABILITY", parent: "2100", kind: "TDS_SALARY_PAYABLE" },
  { code: "3000", name: "Capital & reserves", group: "EQUITY", isGroup: true },
  { code: "3100", name: "Share capital", group: "EQUITY", parent: "3000" },
  { code: "3200", name: "Opening balance difference", group: "EQUITY", parent: "3000", kind: "OPENING" },
  { code: "4000", name: "Income", group: "INCOME", isGroup: true },
  { code: "4100", name: "Sales — machines & spares", group: "INCOME", parent: "4000", kind: "SALES_MACHINE" },
  { code: "4200", name: "Service income", group: "INCOME", parent: "4000", kind: "SALES_SERVICE" },
  { code: "4300", name: "Rental income", group: "INCOME", parent: "4000", kind: "SALES_RENTAL" },
  { code: "4900", name: "Round off", group: "INCOME", parent: "4000", kind: "ROUND_OFF" },
  { code: "5000", name: "Expenses", group: "EXPENSE", isGroup: true },
  { code: "5100", name: "Purchases — materials", group: "EXPENSE", parent: "5000", kind: "PURCHASE" },
  { code: "5200", name: "Job work & subcontract", group: "EXPENSE", parent: "5000", kind: "JOB_WORK" },
  { code: "5300", name: "Freight & transport", group: "EXPENSE", parent: "5000", kind: "FREIGHT" },
  { code: "5400", name: "Technician travel & site expenses", group: "EXPENSE", parent: "5000", kind: "SITE_EXPENSE" },
  { code: "5500", name: "Fleet repairs & maintenance", group: "EXPENSE", parent: "5000", kind: "FLEET_REPAIR" },
  { code: "5600", name: "Salaries & wages", group: "EXPENSE", parent: "5000", kind: "SALARY" },
  { code: "5610", name: "Employer PF & ESI contribution", group: "EXPENSE", parent: "5000", kind: "EMPLOYER_CONTRIB" },
  { code: "5700", name: "Rent, power & admin", group: "EXPENSE", parent: "5000" },
  { code: "5800", name: "Bank charges", group: "EXPENSE", parent: "5000", kind: "BANK_CHARGES" },
];

export type VLine = { kind: string; accountId?: string; debit: string; credit: string; party?: { type: "CUSTOMER" | "VENDOR"; id: string; name: string }; costCentre?: string | null; note?: string };

const D = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);
const dr = (kind: string, amt: Decimal.Value, extra: Partial<VLine> = {}): VLine => ({ kind, debit: D(amt).toFixed(2), credit: "0.00", ...extra });
const cr = (kind: string, amt: Decimal.Value, extra: Partial<VLine> = {}): VLine => ({ kind, debit: "0.00", credit: D(amt).toFixed(2), ...extra });
const nonZero = (l: VLine) => !(D(l.debit).eq(0) && D(l.credit).eq(0));

export const SALES_KIND: Record<string, string> = { MACHINE: "SALES_MACHINE", SERVICE: "SALES_SERVICE", RENTAL: "SALES_RENTAL" };
export const COST_CENTRE_OF_KIND: Record<string, string> = { MACHINE: "MFG", SERVICE: "SERVICE", RENTAL: "RENTAL" };

type Party = { id: string; name: string };
type Tax = { taxable: Decimal.Value; cgst: Decimal.Value; sgst: Decimal.Value; igst: Decimal.Value; roundOff: Decimal.Value; grandTotal: Decimal.Value };

/** Round-off: positive = added to the invoice (income); negative = given away (expense side). */
function roundOffLine(amt: Decimal.Value, side: "sale" | "purchase"): VLine[] {
  const r = D(amt);
  if (r.eq(0)) return [];
  if (side === "sale") return [r.gt(0) ? cr("ROUND_OFF", r) : dr("ROUND_OFF", r.abs())];
  return [r.gt(0) ? dr("ROUND_OFF", r) : cr("ROUND_OFF", r.abs())];
}

/** Sales invoice: Dr Debtors; Cr income of the business line, output GST, round off. A credit note is the mirror. */
export function salesInvoiceLines(doc: Tax & { kind: string; customer: Party; isCreditNote?: boolean }): VLine[] {
  const cc = COST_CENTRE_OF_KIND[doc.kind] ?? null;
  const party = { type: "CUSTOMER" as const, ...doc.customer };
  const lines = [
    dr("DEBTORS", doc.grandTotal, { party }),
    cr(SALES_KIND[doc.kind] ?? "SALES_MACHINE", doc.taxable, { costCentre: cc }),
    cr("CGST_OUT", doc.cgst), cr("SGST_OUT", doc.sgst), cr("IGST_OUT", doc.igst),
    ...roundOffLine(doc.roundOff, "sale"),
  ].filter(nonZero);
  return doc.isCreditNote ? lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })) : lines;
}

/** Purchase bill: Dr purchases (or job work), input GST; Cr Creditors (net of TDS), TDS payable. */
export function purchaseBillLines(doc: Tax & { vendor: Party; tdsAmount: Decimal.Value; expenseKind?: string; costCentre?: string | null }): VLine[] {
  const party = { type: "VENDOR" as const, ...doc.vendor };
  return [
    dr(doc.expenseKind ?? "PURCHASE", doc.taxable, { costCentre: doc.costCentre ?? null }),
    dr("CGST_IN", doc.cgst), dr("SGST_IN", doc.sgst), dr("IGST_IN", doc.igst),
    ...roundOffLine(doc.roundOff, "purchase"),
    cr("CREDITORS", D(doc.grandTotal).sub(doc.tdsAmount), { party }),
    cr("TDS_PAYABLE", doc.tdsAmount, { note: "TDS deducted" }),
  ].filter(nonZero);
}

/** Receipt: Dr bank (amount), Dr TDS receivable (customer's TDS); Cr Debtors (both). */
export function receiptLines(r: { amount: Decimal.Value; tdsAmount: Decimal.Value; bankAccountId: string; customer: Party }): VLine[] {
  return [
    dr("BANK", r.amount, { accountId: r.bankAccountId }),
    dr("TDS_RECEIVABLE", r.tdsAmount),
    cr("DEBTORS", D(r.amount).add(r.tdsAmount), { party: { type: "CUSTOMER", ...r.customer } }),
  ].filter(nonZero);
}

/** Vendor payment: Dr Creditors; Cr bank. */
export function paymentLines(p: { amount: Decimal.Value; bankAccountId: string; vendor: Party }): VLine[] {
  return [dr("CREDITORS", p.amount, { party: { type: "VENDOR", ...p.vendor } }), cr("BANK", p.amount, { accountId: p.bankAccountId })];
}

export function assertBalanced(lines: { debit: Decimal.Value; credit: Decimal.Value }[]): string {
  const d = lines.reduce((s, l) => s.add(l.debit), new Decimal(0));
  const c = lines.reduce((s, l) => s.add(l.credit), new Decimal(0));
  if (!d.eq(c)) throw new Error(`Voucher does not balance: debit ${d.toFixed(2)} ≠ credit ${c.toFixed(2)}.`);
  if (d.lte(0)) throw new Error("Voucher has no amount.");
  return d.toFixed(2);
}

/** Natural balance sign: assets and expenses are debit-positive. */
export const debitNature = (g: string) => g === "ASSET" || g === "EXPENSE";

// ── Allocation and ageing ────────────────────────────────────

/** Allocate an amount to open invoices, oldest first (FIFO). */
export function allocateFifo(amount: Decimal.Value, open: { id: string; balance: Decimal.Value; date: string }[]): { allocations: { id: string; amount: string }[]; unallocated: string } {
  let left = D(amount);
  const allocations: { id: string; amount: string }[] = [];
  for (const o of [...open].sort((a, b) => a.date.localeCompare(b.date))) {
    if (left.lte(0)) break;
    const take = Decimal.min(left, o.balance);
    if (take.gt(0)) { allocations.push({ id: o.id, amount: take.toFixed(2) }); left = left.sub(take); }
  }
  return { allocations, unallocated: left.toFixed(2) };
}

export const AGE_BUCKETS = ["Not due", "1–30", "31–60", "61–90", "90+"] as const;

/** Ageing by days past due date as of a date (yyyy-mm-dd). */
export function ageBucket(dueDate: string, asOf: string): (typeof AGE_BUCKETS)[number] {
  const days = Math.round((Date.parse(asOf) - Date.parse(dueDate)) / 86400000);
  if (days <= 0) return "Not due";
  if (days <= 30) return "1–30";
  if (days <= 60) return "31–60";
  if (days <= 90) return "61–90";
  return "90+";
}

export function ageing<T extends { dueDate: string; balance: Decimal.Value }>(items: T[], asOf: string) {
  const totals = Object.fromEntries(AGE_BUCKETS.map((b) => [b, new Decimal(0)])) as Record<(typeof AGE_BUCKETS)[number], Decimal>;
  for (const i of items) totals[ageBucket(i.dueDate, asOf)] = totals[ageBucket(i.dueDate, asOf)].add(i.balance);
  return { buckets: AGE_BUCKETS.map((b) => ({ bucket: b, amount: totals[b].toFixed(2) })), total: items.reduce((s, i) => s.add(i.balance), new Decimal(0)).toFixed(2) };
}

/** Days overdue of the oldest unpaid invoice (credit-limit rule 5). */
export function maxDaysOverdue(items: { dueDate: string; balance: Decimal.Value }[], asOf: string): number {
  return items.filter((i) => D(i.balance).gt(0)).reduce((m, i) => Math.max(m, Math.round((Date.parse(asOf) - Date.parse(i.dueDate)) / 86400000)), 0);
}

export const VOUCHER_LABEL: Record<string, string> = { SALES: "Sales", PURCHASE: "Purchase", RECEIPT: "Receipt", PAYMENT: "Payment", JOURNAL: "Journal", CONTRA: "Contra", CREDIT_NOTE: "Credit note", OPENING: "Opening" };
export const PAYMENT_MODES = ["NEFT", "RTGS", "IMPS", "UPI", "CHEQUE", "CASH"] as const;
