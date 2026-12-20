import "server-only";
import Decimal from "decimal.js";
import { prisma } from "../db";
import { ageing, ageBucket, debitNature, VOUCHER_LABEL } from "@/lib/accounts";
import { gstr1, gstr3b, periodRange, type GstDoc, type GstBill } from "@/lib/gst-returns";
import { COST_CENTRES } from "@/lib/purchase";
import { isoDate, todayIst } from "@/lib/dates";

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const day = (s: string) => new Date(`${s}T00:00:00Z`);

export async function accountsList(companyId: string) {
  const [accounts, sums] = await Promise.all([
    prisma.ledgerAccount.findMany({ where: { companyId, isActive: true }, orderBy: { code: "asc" } }),
    prisma.journalLine.groupBy({ by: ["accountId"], where: { entry: { companyId, status: "POSTED" } }, _sum: { debit: true, credit: true } }),
  ]);
  return accounts.map((a) => {
    const s = sums.find((x) => x.accountId === a.id);
    const dr = D(s?._sum.debit).add(debitNature(a.group) ? a.openingBalance.toString() : 0);
    const cr = D(s?._sum.credit).add(debitNature(a.group) ? 0 : a.openingBalance.toString());
    return { id: a.id, code: a.code, name: a.name, group: a.group, kind: a.kind, isGroup: a.isGroup, parentId: a.parentId, isSystem: a.isSystem, balance: (debitNature(a.group) ? dr.sub(cr) : cr.sub(dr)).toFixed(2) };
  });
}

export async function bankAccounts(companyId: string) {
  return prisma.ledgerAccount.findMany({ where: { companyId, kind: { in: ["BANK", "CASH"] }, isActive: true }, orderBy: [{ kind: "asc" }, { code: "asc" }], select: { id: true, name: true, kind: true, code: true } });
}

/** Trial balance as of a date: debit/credit balance per ledger (zero lines omitted). */
export async function trialBalance(companyId: string, asOf = todayIst()) {
  const [accounts, sums] = await Promise.all([
    prisma.ledgerAccount.findMany({ where: { companyId, isGroup: false }, orderBy: { code: "asc" } }),
    prisma.journalLine.groupBy({ by: ["accountId"], where: { entry: { companyId, status: "POSTED", date: { lte: day(asOf) } } }, _sum: { debit: true, credit: true } }),
  ]);
  const rows = accounts.map((a) => {
    const s = sums.find((x) => x.accountId === a.id);
    const net = D(s?._sum.debit).sub(D(s?._sum.credit)).add(debitNature(a.group) ? a.openingBalance.toString() : D(a.openingBalance).neg());
    return { id: a.id, code: a.code, name: a.name, group: a.group, debit: net.gt(0) ? net.toFixed(2) : "0.00", credit: net.lt(0) ? net.abs().toFixed(2) : "0.00" };
  }).filter((r) => r.debit !== "0.00" || r.credit !== "0.00");
  const totals = rows.reduce((t, r) => ({ debit: t.debit.add(r.debit), credit: t.credit.add(r.credit) }), { debit: D(0), credit: D(0) });
  return { rows, totals: { debit: totals.debit.toFixed(2), credit: totals.credit.toFixed(2) }, asOf };
}

/** Ledger statement with running balance (optionally one party on a control account). */
export async function ledgerStatement(companyId: string, accountId: string, from: string, to: string, partyId?: string | null) {
  const acc = await prisma.ledgerAccount.findFirst({ where: { id: accountId, companyId } });
  if (!acc) return null;
  const where = { accountId, ...(partyId ? { partyId } : {}), entry: { companyId, status: "POSTED" } };
  const [before, lines] = await Promise.all([
    prisma.journalLine.aggregate({ where: { ...where, entry: { ...where.entry, date: { lt: day(from) } } }, _sum: { debit: true, credit: true } }),
    prisma.journalLine.findMany({ where: { ...where, entry: { ...where.entry, date: { gte: day(from), lte: day(to) } } }, include: { entry: true }, orderBy: [{ entry: { date: "asc" } }, { entry: { docNo: "asc" } }] }),
  ]);
  const dn = debitNature(acc.group);
  const sign = (dr: Decimal, cr: Decimal) => (dn ? dr.sub(cr) : cr.sub(dr));
  let bal = sign(D(before._sum.debit), D(before._sum.credit)).add(partyId ? 0 : acc.openingBalance.toString());
  const opening = bal.toFixed(2);
  const rows = lines.map((l) => {
    bal = bal.add(sign(D(l.debit), D(l.credit)));
    return { id: l.id, entryId: l.entryId, date: isoDate(l.entry.date), docNo: l.entry.docNo, voucherType: VOUCHER_LABEL[l.entry.voucherType] ?? l.entry.voucherType, refType: l.entry.refType, refId: l.entry.refId, refNo: l.entry.refNo, narration: l.entry.narration, party: l.partyName, costCentre: l.costCentre, debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2), balance: bal.toFixed(2), reconciled: !!l.bankLineId };
  });
  return { account: { id: acc.id, code: acc.code, name: acc.name, group: acc.group, kind: acc.kind }, opening, closing: bal.toFixed(2), rows, from, to };
}

export async function dayBook(companyId: string, from: string, to: string) {
  const entries = await prisma.journalEntry.findMany({ where: { companyId, date: { gte: day(from), lte: day(to) } }, include: { lines: { include: { account: { select: { code: true, name: true } } }, orderBy: { lineNo: "asc" } } }, orderBy: [{ date: "desc" }, { docNo: "desc" }], take: 500 });
  return entries.map((e) => ({ id: e.id, docNo: e.docNo, date: isoDate(e.date), voucherType: e.voucherType, voucherLabel: VOUCHER_LABEL[e.voucherType] ?? e.voucherType, narration: e.narration, refType: e.refType, refId: e.refId, refNo: e.refNo, status: e.status, total: D(e.total).toFixed(2), isAuto: e.isAuto, createdByName: e.createdByName, lines: e.lines.map((l) => ({ account: `${l.account.code} ${l.account.name}`, party: l.partyName, debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2), costCentre: l.costCentre })) }));
}

/** Profit & loss by business line (cost centre) for a period. Unallocated costs are shown separately. */
export async function profitAndLoss(companyId: string, from: string, to: string) {
  const lines = await prisma.journalLine.findMany({ where: { entry: { companyId, status: "POSTED", date: { gte: day(from), lte: day(to) } }, account: { group: { in: ["INCOME", "EXPENSE"] } } }, include: { account: { select: { id: true, code: true, name: true, group: true } } } });
  const centres = [...Object.keys(COST_CENTRES), "NONE"];
  const accounts = new Map<string, { code: string; name: string; group: string; by: Record<string, Decimal> }>();
  for (const l of lines) {
    const a = accounts.get(l.accountId) ?? { code: l.account.code, name: l.account.name, group: l.account.group, by: Object.fromEntries(centres.map((c) => [c, D(0)])) };
    const cc = l.costCentre && COST_CENTRES[l.costCentre] ? l.costCentre : "NONE";
    const amt = l.account.group === "INCOME" ? D(l.credit).sub(D(l.debit)) : D(l.debit).sub(D(l.credit));
    a.by[cc] = a.by[cc]!.add(amt);
    accounts.set(l.accountId, a);
  }
  const rows = [...accounts.entries()].map(([id, a]) => ({ id, code: a.code, name: a.name, group: a.group, by: Object.fromEntries(Object.entries(a.by).map(([k, v]) => [k, v.toFixed(2)])), total: Object.values(a.by).reduce((s, v) => s.add(v), D(0)).toFixed(2) })).sort((x, y) => x.code.localeCompare(y.code));
  const sum = (g: string, c?: string) => rows.filter((r) => r.group === g).reduce((s, r) => s.add(c ? r.by[c]! : r.total), D(0));
  const byCentre = centres.map((c) => { const inc = sum("INCOME", c), exp = sum("EXPENSE", c); return { centre: c, label: c === "NONE" ? "Unallocated" : COST_CENTRES[c]!, income: inc.toFixed(2), expense: exp.toFixed(2), profit: inc.sub(exp).toFixed(2) }; });
  return { rows, byCentre, income: sum("INCOME").toFixed(2), expense: sum("EXPENSE").toFixed(2), profit: sum("INCOME").sub(sum("EXPENSE")).toFixed(2), from, to };
}

/** Receivables: open invoices with age, per customer, and bucket totals. */
export async function receivables(companyId: string, asOf = todayIst()) {
  const docs = await prisma.salesDoc.findMany({ where: { companyId, docType: "TI", status: { in: ["APPROVED", "SENT"] }, docDate: { lte: day(asOf) } }, select: { id: true, docNo: true, docDate: true, dueDate: true, customerId: true, customerName: true, grandTotal: true, paidAmount: true, kind: true }, orderBy: { docDate: "asc" } });
  const opening = await prisma.openingBill.findMany({ where: { companyId, partyType: "CUSTOMER", billDate: { lte: day(asOf) } }, orderBy: { billDate: "asc" } });
  const open = [
    ...opening.map((o) => ({ id: o.id, docNo: o.billNo, docDate: isoDate(o.billDate), dueDate: isoDate(o.dueDate), customerId: o.partyId, customerName: o.partyName, kind: "OPENING", total: D(o.amount).toFixed(2), balance: D(o.amount).sub(o.paidAmount.toString()).toFixed(2) })),
    ...docs.map((d) => ({ id: d.id, docNo: d.docNo, docDate: isoDate(d.docDate), dueDate: isoDate(d.dueDate ?? d.docDate), customerId: d.customerId, customerName: d.customerName, kind: d.kind as string, total: D(d.grandTotal).toFixed(2), balance: D(d.grandTotal).sub(d.paidAmount.toString()).toFixed(2) })),
  ].filter((d) => D(d.balance).gt(0)).map((d) => ({ ...d, bucket: ageBucket(d.dueDate, asOf), daysOverdue: Math.max(0, Math.round((Date.parse(asOf) - Date.parse(d.dueDate)) / 86400000)) }));
  const customers = new Map<string, { customerId: string; customerName: string; items: typeof open }>();
  for (const o of open) { const c = customers.get(o.customerId) ?? { customerId: o.customerId, customerName: o.customerName, items: [] }; c.items.push(o); customers.set(o.customerId, c); }
  const limits = await prisma.customer.findMany({ where: { id: { in: [...customers.keys()] } }, select: { id: true, creditLimit: true } });
  return {
    asOf, invoices: open, summary: ageing(open, asOf),
    byCustomer: [...customers.values()].map((c) => ({ customerId: c.customerId, customerName: c.customerName, ...ageing(c.items, asOf), maxDays: Math.max(...c.items.map((i) => i.daysOverdue)), creditLimit: D(limits.find((l) => l.id === c.customerId)?.creditLimit).toFixed(2) })).sort((a, b) => D(b.total).cmp(a.total)),
  };
}

export async function payables(companyId: string, asOf = todayIst()) {
  const bills = await prisma.purchaseDoc.findMany({ where: { companyId, docType: "BILL", status: "APPROVED" }, select: { id: true, docNo: true, vendorInvoiceNo: true, docDate: true, vendorInvoiceDate: true, dueDate: true, vendorId: true, vendorName: true, netPayable: true, paidAmount: true }, orderBy: { docDate: "asc" } });
  const opening = await prisma.openingBill.findMany({ where: { companyId, partyType: "VENDOR", billDate: { lte: day(asOf) } }, orderBy: { billDate: "asc" } });
  const open = [
    ...opening.map((o) => ({ id: o.id, docNo: o.billNo, vendorInvoiceNo: o.billNo as string | null, docDate: isoDate(o.billDate), dueDate: isoDate(o.dueDate), vendorId: o.partyId, vendorName: o.partyName, total: D(o.amount).toFixed(2), balance: D(o.amount).sub(o.paidAmount.toString()).toFixed(2), isOpening: true })),
    ...bills.map((b) => ({ id: b.id, docNo: b.docNo, vendorInvoiceNo: b.vendorInvoiceNo, docDate: isoDate(b.vendorInvoiceDate ?? b.docDate), dueDate: isoDate(b.dueDate ?? b.docDate), vendorId: b.vendorId!, vendorName: b.vendorName ?? "", total: D(b.netPayable).toFixed(2), balance: D(b.netPayable).sub(b.paidAmount.toString()).toFixed(2), isOpening: false })),
  ].filter((b) => D(b.balance).gt(0)).map((b) => ({ ...b, bucket: ageBucket(b.dueDate, asOf), daysOverdue: Math.max(0, Math.round((Date.parse(asOf) - Date.parse(b.dueDate)) / 86400000)) }));
  const vendors = new Map<string, { vendorId: string; vendorName: string; items: typeof open }>();
  for (const o of open) { const v = vendors.get(o.vendorId) ?? { vendorId: o.vendorId, vendorName: o.vendorName, items: [] }; v.items.push(o); vendors.set(o.vendorId, v); }
  return { asOf, bills: open, summary: ageing(open, asOf), byVendor: [...vendors.values()].map((v) => ({ vendorId: v.vendorId, vendorName: v.vendorName, ...ageing(v.items, asOf) })).sort((a, b) => D(b.total).cmp(a.total)) };
}

/** Retention money withheld on machine orders: retention milestones not yet received. */
export async function retentions(companyId: string) {
  const ms = await prisma.paymentMilestone.findMany({ where: { kind: "RETENTION", status: { not: "RECEIVED" }, doc: { companyId, docType: "SO", status: { notIn: ["CANCELLED", "REVISED"] } } }, include: { doc: { select: { id: true, docNo: true, customerName: true, docDate: true } } } });
  const out = [];
  for (const m of ms) {
    const inv = await prisma.documentLink.findFirst({ where: { parentId: m.doc.id, childType: "TI" } });
    const ti = inv ? await prisma.salesDoc.findUnique({ where: { id: inv.childId }, select: { id: true, docNo: true, commissionedOn: true, dispatchedAt: true, docDate: true } }) : null;
    const base = ti?.commissionedOn ?? ti?.dispatchedAt ?? null;
    const due = base && m.dueDays != null ? new Date(base.getTime() + m.dueDays * 86400000) : null;
    out.push({ id: m.id, soId: m.doc.id, soNo: m.doc.docNo, customerName: m.doc.customerName, label: m.label, amount: D(m.amount).toFixed(2), status: m.status, invoiceId: ti?.id ?? null, invoiceNo: ti?.docNo ?? null, commissionedOn: ti?.commissionedOn ? isoDate(ti.commissionedOn) : null, dueDate: due ? isoDate(due) : null });
  }
  return out.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
}

/** GSTR-1 / GSTR-3B / HSN / TDS data for a month ("yyyy-mm"). */
export async function gstReturns(companyId: string, period: string) {
  const { from, to, label } = periodRange(period);
  const docs = await prisma.salesDoc.findMany({ where: { companyId, docType: { in: ["TI", "CN"] }, status: { in: ["APPROVED", "SENT"] }, docDate: { gte: day(from), lte: day(to) } }, include: { lines: true }, orderBy: { docNo: "asc" } });
  const cnParents = await prisma.documentLink.findMany({ where: { childId: { in: docs.filter((d) => d.docType === "CN").map((d) => d.id) }, parentType: "TI" } });
  const parents = cnParents.length ? await prisma.salesDoc.findMany({ where: { id: { in: cnParents.map((p) => p.parentId) } }, select: { id: true, docNo: true, docDate: true } }) : [];
  const gstDocs: GstDoc[] = docs.map((d) => {
    const p = cnParents.find((x) => x.childId === d.id);
    const orig = p ? parents.find((x) => x.id === p.parentId) : null;
    return { docType: d.docType as "TI" | "CN", docNo: d.docNo, docDate: isoDate(d.docDate), gstin: d.billingGstin, customerName: d.customerName, placeOfSupply: d.placeOfSupply, isInterState: d.isInterState, reverseCharge: d.reverseCharge, grandTotal: d.grandTotal.toString(), originalNo: orig?.docNo ?? null, originalDate: orig ? isoDate(orig.docDate) : null, lines: d.lines.map((l) => ({ hsnSac: l.hsnSac, description: l.description, uomCode: l.uomCode, qty: l.qty.toString(), taxRatePct: l.taxRatePct.toString(), taxable: l.taxableAmount.toString(), cgst: l.cgst.toString(), sgst: l.sgst.toString(), igst: l.igst.toString() })) };
  });
  const bills = await prisma.purchaseDoc.findMany({ where: { companyId, docType: "BILL", status: "APPROVED", OR: [{ vendorInvoiceDate: { gte: day(from), lte: day(to) } }, { vendorInvoiceDate: null, docDate: { gte: day(from), lte: day(to) } }] }, include: { vendor: { select: { pan: true } } } });
  const gstBills: GstBill[] = bills.map((b) => ({ gstin: b.vendorGstin, isInterState: b.isInterState, taxable: b.taxableTotal.toString(), cgst: b.cgstTotal.toString(), sgst: b.sgstTotal.toString(), igst: b.igstTotal.toString() }));
  const tdsBills = bills.filter((b) => D(b.tdsAmount).gt(0));
  const tdsSections = new Map<string, { section: string; base: Decimal; tds: Decimal; count: number }>();
  for (const b of tdsBills) { const s = tdsSections.get(b.tdsSection ?? "—") ?? { section: b.tdsSection ?? "—", base: D(0), tds: D(0), count: 0 }; s.base = s.base.add(b.taxableTotal.toString()); s.tds = s.tds.add(b.tdsAmount.toString()); s.count++; tdsSections.set(s.section, s); }
  const tdsReceived = await prisma.receipt.findMany({ where: { companyId, status: "POSTED", tdsAmount: { gt: 0 }, date: { gte: day(from), lte: day(to) } }, select: { docNo: true, date: true, customerName: true, amount: true, tdsAmount: true } });
  return {
    period, label, from, to, gstr1: gstr1(gstDocs), gstr3b: gstr3b(gstDocs, gstBills), counts: { invoices: gstDocs.filter((d) => d.docType === "TI").length, creditNotes: gstDocs.filter((d) => d.docType === "CN").length, bills: bills.length },
    tds: {
      deducted: tdsBills.map((b) => ({ docNo: b.docNo, vendorName: b.vendorName, pan: b.vendor?.pan ?? null, section: b.tdsSection, rate: D(b.tdsRatePct).toString(), base: D(b.taxableTotal).toFixed(2), tds: D(b.tdsAmount).toFixed(2), date: isoDate(b.vendorInvoiceDate ?? b.docDate) })),
      bySection: [...tdsSections.values()].map((s) => ({ section: s.section, count: s.count, base: s.base.toFixed(2), tds: s.tds.toFixed(2) })),
      receivedFromCustomers: tdsReceived.map((r) => ({ docNo: r.docNo, date: isoDate(r.date), customerName: r.customerName, amount: D(r.amount).toFixed(2), tds: D(r.tdsAmount).toFixed(2) })),
    },
    pendingIrn: docs.filter((d) => d.einvoiceStatus === "PENDING" || d.einvoiceStatus === "FAILED").map((d) => ({ id: d.id, docNo: d.docNo, error: d.einvoiceError })),
  };
}

/** Bank reconciliation workspace for one bank ledger. */
export async function bankReco(companyId: string, accountId: string) {
  const [statements, unreconciled, balance] = await Promise.all([
    prisma.bankStatement.findMany({ where: { companyId, accountId }, orderBy: { createdAt: "desc" }, take: 6, include: { lines: { orderBy: { lineNo: "asc" } } } }),
    prisma.journalLine.findMany({ where: { accountId, bankLineId: null, entry: { companyId, status: "POSTED" } }, include: { entry: { select: { date: true, docNo: true, refNo: true, narration: true, voucherType: true } } }, orderBy: { entry: { date: "desc" } }, take: 300 }),
    prisma.journalLine.aggregate({ where: { accountId, entry: { companyId, status: "POSTED" } }, _sum: { debit: true, credit: true } }),
  ]);
  const bookEntry = new Map(unreconciled.map((l) => [l.id, l]));
  const matchedIds = statements.flatMap((s) => s.lines.map((l) => l.journalLineId).filter((x): x is string => !!x));
  const matched = matchedIds.length ? await prisma.journalLine.findMany({ where: { id: { in: matchedIds } }, include: { entry: { select: { date: true, docNo: true, refNo: true, narration: true, voucherType: true } } } }) : [];
  for (const m of matched) bookEntry.set(m.id, m);
  const describe = (id: string | null) => { const l = id ? bookEntry.get(id) : null; return l ? { id: l.id, date: isoDate(l.entry.date), docNo: l.entry.docNo, refNo: l.entry.refNo, narration: l.entry.narration, party: l.partyName, amount: D(l.debit).gt(0) ? D(l.debit).toFixed(2) : D(l.credit).toFixed(2), direction: D(l.debit).gt(0) ? "IN" : "OUT" } : null; };
  const bookBalance = D(balance._sum.debit).sub(D(balance._sum.credit));
  const latest = statements[0];
  const stmtBalance = latest?.lines.at(-1)?.balance ?? latest?.closingBalance ?? null;
  return {
    bookBalance: bookBalance.toFixed(2), statementBalance: stmtBalance ? D(stmtBalance).toFixed(2) : null,
    statements: statements.map((s) => ({ id: s.id, fileName: s.fileName, from: isoDate(s.fromDate), to: isoDate(s.toDate), createdAt: s.createdAt.toISOString(), counts: { total: s.lines.length, matched: s.lines.filter((l) => l.status === "MATCHED").length, suggested: s.lines.filter((l) => l.status === "SUGGESTED").length, unmatched: s.lines.filter((l) => l.status === "UNMATCHED").length }, lines: s.lines.map((l) => ({ id: l.id, date: isoDate(l.date), description: l.description, reference: l.reference, debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2), balance: l.balance ? D(l.balance).toFixed(2) : null, status: l.status, score: l.score, matchedByName: l.matchedByName, book: describe(l.journalLineId) })) })),
    unreconciled: unreconciled.map((l) => describe(l.id)!),
  };
}

/** Receipts / payments lists. */
export async function receiptsList(companyId: string) {
  const rows = await prisma.receipt.findMany({ where: { companyId }, include: { allocations: true }, orderBy: [{ date: "desc" }, { docNo: "desc" }], take: 500 });
  const inv = await prisma.salesDoc.findMany({ where: { id: { in: rows.flatMap((r) => r.allocations.map((a) => a.invoiceId)) } }, select: { id: true, docNo: true } });
  const banks = await prisma.ledgerAccount.findMany({ where: { companyId, kind: { in: ["BANK", "CASH"] } }, select: { id: true, name: true } });
  return rows.map((r) => ({ id: r.id, docNo: r.docNo, date: isoDate(r.date), customerId: r.customerId, customerName: r.customerName, amount: D(r.amount).toFixed(2), tdsAmount: D(r.tdsAmount).toFixed(2), mode: r.mode, reference: r.reference, notes: r.notes, status: r.status, unallocated: D(r.unallocated).toFixed(2), bank: banks.find((b) => b.id === r.bankAccountId)?.name ?? "—", cancelledReason: r.cancelledReason, allocations: r.allocations.map((a) => ({ invoiceId: a.invoiceId, invoiceNo: inv.find((i) => i.id === a.invoiceId)?.docNo ?? "—", amount: D(a.amount).toFixed(2) })) }));
}

export async function paymentsList(companyId: string) {
  const rows = await prisma.vendorPayment.findMany({ where: { companyId }, include: { allocations: true }, orderBy: [{ date: "desc" }, { docNo: "desc" }], take: 500 });
  const bills = await prisma.purchaseDoc.findMany({ where: { id: { in: rows.flatMap((r) => r.allocations.map((a) => a.billId)) } }, select: { id: true, docNo: true, vendorInvoiceNo: true } });
  const banks = await prisma.ledgerAccount.findMany({ where: { companyId, kind: { in: ["BANK", "CASH"] } }, select: { id: true, name: true } });
  return rows.map((r) => ({ id: r.id, docNo: r.docNo, date: isoDate(r.date), vendorId: r.vendorId, vendorName: r.vendorName, amount: D(r.amount).toFixed(2), mode: r.mode, reference: r.reference, notes: r.notes, status: r.status, bank: banks.find((b) => b.id === r.bankAccountId)?.name ?? "—", cancelledReason: r.cancelledReason, allocations: r.allocations.map((a) => ({ billId: a.billId, billNo: bills.find((b) => b.id === a.billId)?.docNo ?? "—", vendorInvoiceNo: bills.find((b) => b.id === a.billId)?.vendorInvoiceNo ?? null, amount: D(a.amount).toFixed(2) })) }));
}
