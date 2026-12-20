import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { DEFAULT_COA, salesInvoiceLines, purchaseBillLines, receiptLines, paymentLines, assertBalanced, allocateFifo, maxDaysOverdue, type VLine } from "@/lib/accounts";
import { isoDate, todayIst } from "@/lib/dates";
import { BusinessError, type ServiceCtx, type Tx } from "./types";

const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());

/** Create the default chart of accounts and one ledger per company bank account (idempotent). */
export async function ensureCoa(tx: Tx, companyId: string) {
  const existing = await tx.ledgerAccount.findMany({ where: { companyId }, select: { code: true, id: true } });
  const byCode = new Map(existing.map((a) => [a.code, a.id]));
  const missingKind = await tx.ledgerAccount.findMany({ where: { companyId, isSystem: true, kind: null }, select: { id: true, code: true } });
  for (const m of missingKind) {
    const def = DEFAULT_COA.find((a) => a.code === m.code && a.kind);
    if (def) await tx.ledgerAccount.update({ where: { id: m.id }, data: { kind: def.kind } });
  }
  for (const a of DEFAULT_COA) {
    if (byCode.has(a.code)) continue;
    const created = await tx.ledgerAccount.create({ data: { companyId, code: a.code, name: a.name, group: a.group, isGroup: !!a.isGroup, kind: a.kind ?? null, isSystem: true, parentId: a.parent ? byCode.get(a.parent) ?? null : null } });
    byCode.set(a.code, created.id);
  }
  const banks = await tx.companyBankAccount.findMany({ where: { companyId, isActive: true }, orderBy: { createdAt: "asc" } });
  const parentId = byCode.get("1120") ?? null;
  for (const [i, b] of banks.entries()) {
    if (await tx.ledgerAccount.findFirst({ where: { companyId, bankAccountId: b.id } })) continue;
    let code = `112${i + 1}`;
    while (byCode.has(code)) code = String(Number(code) + 10);
    const created = await tx.ledgerAccount.create({ data: { companyId, code, name: `${b.bankName} ${b.accountNumber.slice(-4)}`, group: "ASSET", kind: "BANK", isSystem: true, parentId, bankAccountId: b.id } });
    byCode.set(code, created.id);
  }
}

async function accountIds(tx: Tx, companyId: string) {
  let rows = await tx.ledgerAccount.findMany({ where: { companyId, kind: { not: null } }, select: { id: true, kind: true } });
  const known = new Set(rows.map((r) => r.kind));
  if (DEFAULT_COA.some((a) => a.kind && !known.has(a.kind))) {
    await ensureCoa(tx, companyId);
    rows = await tx.ledgerAccount.findMany({ where: { companyId, kind: { not: null } }, select: { id: true, kind: true } });
  }
  const map = new Map<string, string>();
  for (const r of rows) if (r.kind && !map.has(r.kind)) map.set(r.kind, r.id);
  return map;
}

export type VoucherInput = { voucherType: string; date: string; narration?: string | null; refType?: string | null; refId?: string | null; refNo?: string | null; lines: VLine[]; isAuto?: boolean };

/** Post a balanced voucher. Lines name an account by kind (system accounts) or by id. */
export async function postVoucher(tx: Tx, ctx: ServiceCtx, v: VoucherInput) {
  const total = (() => { try { return assertBalanced(v.lines); } catch (e) { throw new BusinessError((e as Error).message); } })();
  const ids = await accountIds(tx, ctx.companyId);
  const lines = v.lines.map((l, i) => {
    const accountId = l.accountId ?? ids.get(l.kind);
    if (!accountId) throw new BusinessError(`No ledger account for ${l.kind}. Check the chart of accounts.`);
    return { lineNo: i + 1, accountId, debit: l.debit, credit: l.credit, partyType: l.party?.type ?? null, partyId: l.party?.id ?? null, partyName: l.party?.name ?? null, costCentre: l.costCentre ?? null, note: l.note ?? null };
  });
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "JV", fyId: ctx.fyId }, tx);
  return tx.journalEntry.create({
    data: {
      companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, createdByName: ctx.user?.name ?? "System", docNo,
      voucherType: v.voucherType, date: toDate(v.date), narration: v.narration ?? null, refType: v.refType ?? null, refId: v.refId ?? null, refNo: v.refNo ?? null,
      total, isAuto: v.isAuto ?? true, lines: { create: lines },
    },
  });
}

/** Cancel the vouchers of a source document (reports exclude cancelled vouchers). */
export async function cancelVouchersFor(tx: Tx, refId: string, reason: string) {
  const reconciled = await tx.journalLine.count({ where: { entry: { refId, status: "POSTED" }, bankLineId: { not: null } } });
  if (reconciled) throw new BusinessError("This entry is reconciled with the bank statement. Un-match it in Bank reconciliation first.");
  await tx.journalEntry.updateMany({ where: { refId, status: "POSTED" }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledReason: reason } });
}

// ── Sales invoices and credit notes ──────────────────────────

/** Post a tax invoice or credit note to the ledgers. Idempotent per document. */
export async function postSalesDocVoucher(tx: Tx, ctx: ServiceCtx, docId: string) {
  if (await tx.journalEntry.findFirst({ where: { refId: docId, status: "POSTED" } })) return;
  const d = await tx.salesDoc.findUniqueOrThrow({ where: { id: docId } });
  const isCn = d.docType === "CN";
  await postVoucher(tx, ctx, {
    voucherType: isCn ? "CREDIT_NOTE" : "SALES", date: isoDate(d.docDate), refType: d.docType, refId: d.id, refNo: d.docNo,
    narration: `${isCn ? "Credit note" : "Invoice"} ${d.docNo} · ${d.customerName}`,
    lines: salesInvoiceLines({ kind: d.kind, customer: { id: d.customerId, name: d.customerName }, taxable: d.taxableTotal.toString(), cgst: d.cgstTotal.toString(), sgst: d.sgstTotal.toString(), igst: d.igstTotal.toString(), roundOff: d.roundOff.toString(), grandTotal: d.grandTotal.toString(), isCreditNote: isCn }),
  });
}

export async function postPurchaseBillVoucher(tx: Tx, ctx: ServiceCtx, billId: string) {
  if (await tx.journalEntry.findFirst({ where: { refId: billId, status: "POSTED" } })) return;
  const b = await tx.purchaseDoc.findUniqueOrThrow({ where: { id: billId }, include: { lines: { include: { item: { select: { type: true } } } } } });
  const allService = b.lines.length > 0 && b.lines.every((l) => l.hsnSac.startsWith("99"));
  await postVoucher(tx, ctx, {
    voucherType: "PURCHASE", date: isoDate(b.vendorInvoiceDate ?? b.docDate), refType: "BILL", refId: b.id, refNo: b.docNo,
    narration: `Bill ${b.vendorInvoiceNo ?? b.docNo} · ${b.vendorName}`,
    lines: purchaseBillLines({ vendor: { id: b.vendorId!, name: b.vendorName ?? "" }, taxable: b.taxableTotal.toString(), cgst: b.cgstTotal.toString(), sgst: b.sgstTotal.toString(), igst: b.igstTotal.toString(), roundOff: b.roundOff.toString(), grandTotal: b.grandTotal.toString(), tdsAmount: b.tdsAmount.toString(), expenseKind: allService ? "JOB_WORK" : "PURCHASE", costCentre: b.costCentre }),
  });
}

// ── Receivables ──────────────────────────────────────────────

export const invoiceBalance = (d: { grandTotal: { toString(): string }; paidAmount: { toString(): string } }) => D(d.grandTotal).sub(D(d.paidAmount));

/** Open tax invoices of a customer, plus bills migrated as opening outstanding (kind "OPENING"), oldest first. */
export async function openInvoices(tx: Tx, companyId: string, customerId: string) {
  const docs = await tx.salesDoc.findMany({ where: { companyId, customerId, docType: "TI", status: { in: ["APPROVED", "SENT"] } }, orderBy: { docDate: "asc" }, select: { id: true, docNo: true, docDate: true, dueDate: true, grandTotal: true, paidAmount: true, kind: true } });
  const opening = await tx.openingBill.findMany({ where: { companyId, partyType: "CUSTOMER", partyId: customerId }, orderBy: { billDate: "asc" } });
  const rows = [
    ...opening.map((o) => ({ id: o.id, docNo: o.billNo, docDate: o.billDate, dueDate: o.dueDate as Date | null, grandTotal: o.amount, paidAmount: o.paidAmount, kind: "OPENING" })),
    ...docs,
  ];
  return rows.map((d) => ({ ...d, balance: invoiceBalance(d) })).filter((d) => d.balance.gt(0)).sort((a, b) => a.docDate.getTime() - b.docDate.getTime());
}

/** Add to (or take back from) what was received against an invoice or an opening bill. */
async function bumpPaid(tx: Tx, kind: "sale" | "purchase", id: string, delta: Decimal.Value) {
  const amt = D(delta);
  const data = { paidAmount: amt.gte(0) ? { increment: amt.toFixed(2) } : { decrement: amt.abs().toFixed(2) } };
  const n = kind === "sale" ? await tx.salesDoc.updateMany({ where: { id }, data }) : await tx.purchaseDoc.updateMany({ where: { id }, data });
  if (!n.count) await tx.openingBill.updateMany({ where: { id }, data });
}

/** Customer outstanding (ledger) and days overdue of the oldest unpaid invoice (credit rule 5). */
export async function customerExposure(tx: Tx, companyId: string, customerId: string) {
  const agg = await tx.journalLine.aggregate({ where: { partyId: customerId, partyType: "CUSTOMER", entry: { companyId, status: "POSTED" } }, _sum: { debit: true, credit: true } });
  const outstanding = D(agg._sum.debit).sub(D(agg._sum.credit));
  const open = await openInvoices(tx, companyId, customerId);
  const overdueDays = maxDaysOverdue(open.map((o) => ({ dueDate: isoDate(o.dueDate ?? o.docDate), balance: o.balance.toString() })), todayIst());
  return { outstanding: outstanding.toFixed(2), overdueDays };
}

export type ReceiptInput = {
  customerId: string; date: string; amount: string; tdsAmount?: string; mode: string; bankAccountId: string; reference?: string | null; notes?: string | null;
  /** explicit allocations; omitted → oldest invoices first */
  allocations?: { invoiceId: string; amount: string }[];
};

export async function createReceipt(ctx: ServiceCtx, r: ReceiptInput, tx: Tx) {
  const amount = D(r.amount);
  const tds = D(r.tdsAmount || 0);
  if (amount.lte(0)) throw new BusinessError("Enter the amount received.", { fieldErrors: { amount: "More than zero" } });
  const customer = await tx.customer.findFirst({ where: { id: r.customerId, companyId: ctx.companyId } });
  if (!customer) throw new BusinessError("Customer not found.", { fieldErrors: { customerId: "Pick a customer" } });
  const bank = await tx.ledgerAccount.findFirst({ where: { id: r.bankAccountId, companyId: ctx.companyId, kind: { in: ["BANK", "CASH"] } } });
  if (!bank) throw new BusinessError("Pick the bank or cash account.", { fieldErrors: { bankAccountId: "Required" } });
  const open = await openInvoices(tx, ctx.companyId, customer.id);
  const credit = amount.add(tds);
  let allocations: { id: string; amount: string }[];
  let unallocated: string;
  if (r.allocations?.length) {
    allocations = r.allocations.filter((a) => D(a.amount).gt(0)).map((a) => ({ id: a.invoiceId, amount: D(a.amount).toFixed(2) }));
    for (const a of allocations) {
      const inv = open.find((o) => o.id === a.id);
      if (!inv) throw new BusinessError("An allocated invoice is not open for this customer.");
      if (D(a.amount).gt(inv.balance)) throw new BusinessError(`${inv.docNo}: only ${inv.balance.toFixed(2)} is due.`);
    }
    const sum = allocations.reduce((s, a) => s.add(a.amount), new Decimal(0));
    if (sum.gt(credit)) throw new BusinessError("Allocations are more than the amount received plus TDS.");
    unallocated = credit.sub(sum).toFixed(2);
  } else ({ allocations, unallocated } = allocateFifo(credit, open.map((o) => ({ id: o.id, balance: o.balance.toString(), date: isoDate(o.docDate) }))));

  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "RCPT", fyId: ctx.fyId }, tx);
  const receipt = await tx.receipt.create({
    data: {
      companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, docNo, date: toDate(r.date), customerId: customer.id, customerName: customer.name,
      amount: amount.toFixed(2), tdsAmount: tds.toFixed(2), mode: r.mode, bankAccountId: bank.id, reference: r.reference || null, notes: r.notes || null, unallocated,
      allocations: { create: allocations.map((a) => ({ invoiceId: a.id, invoiceNo: open.find((o) => o.id === a.id)!.docNo, amount: a.amount })) },
    },
  });
  for (const a of allocations) await bumpPaid(tx, "sale", a.id, a.amount);
  await settleMilestones(tx, allocations.map((a) => a.id));
  const je = await postVoucher(tx, ctx, { voucherType: "RECEIPT", date: r.date, refType: "RCPT", refId: receipt.id, refNo: docNo, narration: `Receipt ${docNo} · ${customer.name}${r.reference ? ` · ${r.reference}` : ""}`, lines: receiptLines({ amount: amount.toString(), tdsAmount: tds.toString(), bankAccountId: bank.id, customer: { id: customer.id, name: customer.name } }) });
  await tx.receipt.update({ where: { id: receipt.id }, data: { journalId: je.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "Receipt", entityId: receipt.id, label: `Receipt ${docNo}`, after: { customer: customer.name, amount: amount.toFixed(2), tds: tds.toFixed(2), allocated: allocations.map((a) => `${open.find((o) => o.id === a.id)!.docNo}: ${a.amount}`).join(", ") || "on account" } }, tx);
  return receipt;
}

/** A sales order milestone counts as received once its invoice is fully paid. */
async function settleMilestones(tx: Tx, invoiceIds: string[]) {
  for (const id of invoiceIds) {
    const inv = await tx.salesDoc.findUnique({ where: { id }, select: { grandTotal: true, paidAmount: true } });
    if (!inv || invoiceBalance(inv).gt(0)) continue;
    const soLinks = await tx.documentLink.findMany({ where: { childId: id, parentType: "SO" } });
    for (const l of soLinks) await tx.paymentMilestone.updateMany({ where: { docId: l.parentId, status: "INVOICED" }, data: { status: "RECEIVED" } });
  }
}

export async function cancelReceipt(ctx: ServiceCtx, id: string, reason: string, tx: Tx) {
  if (!reason.trim()) throw new BusinessError("A reason is required to cancel.");
  const r = await tx.receipt.findFirst({ where: { id, companyId: ctx.companyId }, include: { allocations: true } });
  if (!r) throw new BusinessError("Receipt not found.");
  if (r.status === "CANCELLED") throw new BusinessError("Already cancelled.");
  await cancelVouchersFor(tx, r.id, reason);
  for (const a of r.allocations) await bumpPaid(tx, "sale", a.invoiceId, D(a.amount).neg());
  await tx.receipt.update({ where: { id: r.id }, data: { status: "CANCELLED", cancelledReason: reason } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "Receipt", entityId: r.id, label: `Receipt ${r.docNo}`, before: { status: "POSTED" }, after: { status: "CANCELLED", reason } }, tx);
}

// ── Payables ─────────────────────────────────────────────────

export async function openBills(tx: Tx, companyId: string, vendorId: string) {
  const bills = await tx.purchaseDoc.findMany({ where: { companyId, vendorId, docType: "BILL", status: "APPROVED" }, orderBy: { docDate: "asc" }, select: { id: true, docNo: true, vendorInvoiceNo: true, docDate: true, dueDate: true, netPayable: true, paidAmount: true } });
  const opening = await tx.openingBill.findMany({ where: { companyId, partyType: "VENDOR", partyId: vendorId }, orderBy: { billDate: "asc" } });
  const rows = [
    ...opening.map((o) => ({ id: o.id, docNo: o.billNo, vendorInvoiceNo: o.billNo as string | null, docDate: o.billDate, dueDate: o.dueDate as Date | null, netPayable: o.amount, paidAmount: o.paidAmount })),
    ...bills,
  ];
  return rows.map((b) => ({ ...b, balance: D(b.netPayable).sub(D(b.paidAmount)) })).filter((b) => b.balance.gt(0)).sort((a, b) => a.docDate.getTime() - b.docDate.getTime());
}

export type PaymentInput = { vendorId: string; date: string; amount: string; mode: string; bankAccountId: string; reference?: string | null; notes?: string | null; allocations?: { billId: string; amount: string }[] };

export async function createVendorPayment(ctx: ServiceCtx, p: PaymentInput, tx: Tx) {
  const amount = D(p.amount);
  if (amount.lte(0)) throw new BusinessError("Enter the amount paid.", { fieldErrors: { amount: "More than zero" } });
  const vendor = await tx.vendor.findFirst({ where: { id: p.vendorId, companyId: ctx.companyId } });
  if (!vendor) throw new BusinessError("Vendor not found.", { fieldErrors: { vendorId: "Pick a vendor" } });
  const bank = await tx.ledgerAccount.findFirst({ where: { id: p.bankAccountId, companyId: ctx.companyId, kind: { in: ["BANK", "CASH"] } } });
  if (!bank) throw new BusinessError("Pick the bank or cash account.", { fieldErrors: { bankAccountId: "Required" } });
  const open = await openBills(tx, ctx.companyId, vendor.id);
  let allocations: { id: string; amount: string }[];
  let unallocated: string;
  if (p.allocations?.length) {
    allocations = p.allocations.filter((a) => D(a.amount).gt(0)).map((a) => ({ id: a.billId, amount: D(a.amount).toFixed(2) }));
    for (const a of allocations) {
      const b = open.find((o) => o.id === a.id);
      if (!b) throw new BusinessError("An allocated bill is not open for this vendor.");
      if (D(a.amount).gt(b.balance)) throw new BusinessError(`${b.vendorInvoiceNo ?? b.docNo}: only ${b.balance.toFixed(2)} is payable.`);
    }
    const sum = allocations.reduce((s, a) => s.add(a.amount), new Decimal(0));
    if (sum.gt(amount)) throw new BusinessError("Allocations are more than the amount paid.");
    unallocated = amount.sub(sum).toFixed(2);
  } else ({ allocations, unallocated } = allocateFifo(amount, open.map((o) => ({ id: o.id, balance: o.balance.toString(), date: isoDate(o.docDate) }))));
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "PAY", fyId: ctx.fyId }, tx);
  const pay = await tx.vendorPayment.create({
    data: {
      companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, docNo, date: toDate(p.date), vendorId: vendor.id, vendorName: vendor.name,
      amount: amount.toFixed(2), mode: p.mode, bankAccountId: bank.id, reference: p.reference || null, notes: p.notes || null, unallocated,
      allocations: { create: allocations.map((a) => ({ billId: a.id, billNo: open.find((o) => o.id === a.id)!.docNo, amount: a.amount })) },
    },
  });
  for (const a of allocations) await bumpPaid(tx, "purchase", a.id, a.amount);
  const je = await postVoucher(tx, ctx, { voucherType: "PAYMENT", date: p.date, refType: "PAY", refId: pay.id, refNo: docNo, narration: `Payment ${docNo} · ${vendor.name}${p.reference ? ` · ${p.reference}` : ""}`, lines: paymentLines({ amount: amount.toString(), bankAccountId: bank.id, vendor: { id: vendor.id, name: vendor.name } }) });
  await tx.vendorPayment.update({ where: { id: pay.id }, data: { journalId: je.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "VendorPayment", entityId: pay.id, label: `Payment ${docNo}`, after: { vendor: vendor.name, amount: amount.toFixed(2) } }, tx);
  return pay;
}

export async function cancelVendorPayment(ctx: ServiceCtx, id: string, reason: string, tx: Tx) {
  if (!reason.trim()) throw new BusinessError("A reason is required to cancel.");
  const p = await tx.vendorPayment.findFirst({ where: { id, companyId: ctx.companyId }, include: { allocations: true } });
  if (!p) throw new BusinessError("Payment not found.");
  if (p.status === "CANCELLED") throw new BusinessError("Already cancelled.");
  await cancelVouchersFor(tx, p.id, reason);
  for (const a of p.allocations) await bumpPaid(tx, "purchase", a.billId, D(a.amount).neg());
  await tx.vendorPayment.update({ where: { id: p.id }, data: { status: "CANCELLED", cancelledReason: reason } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "VendorPayment", entityId: p.id, label: `Payment ${p.docNo}`, before: { status: "POSTED" }, after: { status: "CANCELLED", reason } }, tx);
}

// ── Manual journal / contra ──────────────────────────────────

export type JournalInput = { voucherType: "JOURNAL" | "CONTRA"; date: string; narration: string; lines: { accountId: string; debit: string; credit: string; partyType?: "CUSTOMER" | "VENDOR" | null; partyId?: string | null; costCentre?: string | null; note?: string | null }[] };

export async function createJournal(ctx: ServiceCtx, j: JournalInput, tx: Tx) {
  if (!j.narration.trim()) throw new BusinessError("Write a narration.", { fieldErrors: { narration: "Required" } });
  const lines = j.lines.filter((l) => D(l.debit).gt(0) || D(l.credit).gt(0));
  if (lines.length < 2) throw new BusinessError("A voucher needs at least two lines.");
  if (lines.some((l) => D(l.debit).gt(0) && D(l.credit).gt(0))) throw new BusinessError("A line is either a debit or a credit, not both.");
  const accounts = await tx.ledgerAccount.findMany({ where: { id: { in: lines.map((l) => l.accountId) }, companyId: ctx.companyId } });
  if (accounts.length !== new Set(lines.map((l) => l.accountId)).size) throw new BusinessError("An account was not found.");
  if (accounts.some((a) => a.isGroup)) throw new BusinessError("Post to ledger accounts, not to groups.");
  if (j.voucherType === "CONTRA" && accounts.some((a) => a.kind !== "BANK" && a.kind !== "CASH")) throw new BusinessError("A contra voucher moves money between bank and cash accounts only.");
  const control = accounts.filter((a) => a.kind === "DEBTORS" || a.kind === "CREDITORS").map((a) => a.id);
  const parties = new Map<string, string>();
  for (const l of lines) {
    if (control.includes(l.accountId) && !l.partyId) throw new BusinessError("Lines on Sundry debtors or creditors need a customer or vendor.");
    if (l.partyId && !parties.has(l.partyId)) {
      const name = l.partyType === "VENDOR" ? (await tx.vendor.findFirst({ where: { id: l.partyId, companyId: ctx.companyId } }))?.name : (await tx.customer.findFirst({ where: { id: l.partyId, companyId: ctx.companyId } }))?.name;
      if (!name) throw new BusinessError("Party not found.");
      parties.set(l.partyId, name);
    }
  }
  const je = await postVoucher(tx, ctx, {
    voucherType: j.voucherType, date: j.date, narration: j.narration, isAuto: false,
    lines: lines.map((l) => ({ kind: "MANUAL", accountId: l.accountId, debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2), party: l.partyId ? { type: l.partyType ?? "CUSTOMER", id: l.partyId, name: parties.get(l.partyId)! } : undefined, costCentre: l.costCentre ?? null, note: l.note ?? undefined })),
  });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "JournalEntry", entityId: je.id, label: `${j.voucherType === "CONTRA" ? "Contra" : "Journal"} ${je.docNo}`, after: { total: je.total.toString(), narration: j.narration } }, tx);
  return je;
}

export async function cancelJournal(ctx: ServiceCtx, id: string, reason: string, tx: Tx) {
  const je = await tx.journalEntry.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!je) throw new BusinessError("Voucher not found.");
  if (je.isAuto) throw new BusinessError(`This voucher was posted from ${je.refNo ?? "a document"}. Cancel that document instead.`);
  if (je.status === "CANCELLED") throw new BusinessError("Already cancelled.");
  if (!reason.trim()) throw new BusinessError("A reason is required to cancel.");
  await cancelVouchersFor(tx, je.id, reason);
  await tx.journalEntry.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledReason: reason } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "JournalEntry", entityId: id, label: `Voucher ${je.docNo}`, after: { reason } }, tx);
}

/** Opening balances from customer masters (migrated receivables), once. */
export async function postCustomerOpenings(tx: Tx, ctx: ServiceCtx, date: string) {
  const customers = await tx.customer.findMany({ where: { companyId: ctx.companyId, openingBalance: { gt: 0 } } });
  if (!customers.length || (await tx.journalEntry.findFirst({ where: { companyId: ctx.companyId, voucherType: "OPENING", refType: "CUSTOMER_OPENING" } }))) return;
  const total = customers.reduce((s, c) => s.add(c.openingBalance.toString()), new Decimal(0));
  await postVoucher(tx, ctx, {
    voucherType: "OPENING", date, refType: "CUSTOMER_OPENING", refNo: "Opening", narration: "Opening receivables (migrated)",
    lines: [...customers.map((c) => ({ kind: "DEBTORS", debit: D(c.openingBalance).toFixed(2), credit: "0.00", party: { type: "CUSTOMER" as const, id: c.id, name: c.name } })), { kind: "OPENING", debit: "0.00", credit: total.toFixed(2) }],
  });
}

export const withTx = <T,>(fn: (tx: Tx) => Promise<T>) => prisma.$transaction((tx) => fn(tx), { timeout: 30000 });

// ── Opening outstanding (STERP migration) ───────────────────

export type OpeningBillInput = { partyType: "CUSTOMER" | "VENDOR"; partyId: string; partyName: string; billNo: string; billDate: string; dueDate: string; amount: string };

/**
 * One migrated outstanding bill: stored so it ages and takes allocations, and
 * posted to the party ledger against "Opening balance difference".
 */
export async function createOpeningBill(ctx: ServiceCtx, b: OpeningBillInput, tx: Tx) {
  const amt = D(b.amount);
  if (amt.eq(0)) throw new BusinessError("The pending amount is zero.");
  const dup = await tx.openingBill.findUnique({ where: { companyId_partyType_partyId_billNo: { companyId: ctx.companyId, partyType: b.partyType, partyId: b.partyId, billNo: b.billNo } } });
  if (dup) throw new BusinessError(`Bill ${b.billNo} of ${b.partyName} is already imported.`);
  const bill = await tx.openingBill.create({ data: { companyId: ctx.companyId, partyType: b.partyType, partyId: b.partyId, partyName: b.partyName, billNo: b.billNo, billDate: toDate(b.billDate), dueDate: toDate(b.dueDate), amount: amt.toFixed(2), createdById: ctx.user?.id } });
  const party = { type: b.partyType, id: b.partyId, name: b.partyName };
  const ctrl = b.partyType === "CUSTOMER" ? "DEBTORS" : "CREDITORS";
  // customer: + is a receivable (Dr debtors); vendor: + is a payable (Cr creditors)
  const partyDr = b.partyType === "CUSTOMER" ? amt.gt(0) : amt.lt(0);
  const a = amt.abs().toFixed(2);
  const je = await postVoucher(tx, ctx, {
    voucherType: "OPENING", date: b.billDate, refType: "OPENING_BILL", refId: bill.id, refNo: b.billNo, narration: `Opening ${b.partyType === "CUSTOMER" ? "receivable" : "payable"} · ${b.partyName} · ${b.billNo}`,
    lines: partyDr ? [{ kind: ctrl, debit: a, credit: "0.00", party }, { kind: "OPENING", debit: "0.00", credit: a }] : [{ kind: "OPENING", debit: a, credit: "0.00" }, { kind: ctrl, debit: "0.00", credit: a, party }],
  });
  await tx.openingBill.update({ where: { id: bill.id }, data: { journalId: je.id } });
  return bill;
}
