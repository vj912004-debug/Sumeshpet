import Decimal from "decimal.js";
import { prisma } from "../db";
import { todayIst, isoDate } from "@/lib/dates";
import { generateIrn } from "./dispatch";
import { runMrp } from "./make";
import { notifyRole } from "./notify";
import type { ServiceCtx } from "./types";

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());

/** Retry IRNs that are pending or failed (provider down, transient errors). */
export async function retryIrns(ctx: ServiceCtx) {
  const docs = await prisma.salesDoc.findMany({ where: { companyId: ctx.companyId, docType: { in: ["TI", "CN"] }, status: { in: ["APPROVED", "SENT"] }, einvoiceStatus: { in: ["PENDING", "FAILED"] } }, select: { id: true } });
  let ok = 0;
  for (const d of docs) {
    const r = await prisma.$transaction((tx) => generateIrn(tx, ctx, d.id, { quiet: true }), { timeout: 20000 }).catch(() => null);
    if (r) ok++;
  }
  return { tried: docs.length, generated: ok };
}

/**
 * Payment reminders: one note to accounts per customer with overdue invoices (at 1, 7, 15, 30 days
 * past due and weekly after), so follow-up calls are planned. Read-only on documents.
 */
export async function paymentReminders(companyId: string) {
  const today = todayIst();
  const docs = await prisma.salesDoc.findMany({ where: { companyId, docType: "TI", status: { in: ["APPROVED", "SENT"] }, dueDate: { lt: new Date(`${today}T00:00:00Z`) } }, select: { id: true, docNo: true, customerId: true, customerName: true, dueDate: true, grandTotal: true, paidAmount: true } });
  const byCustomer = new Map<string, { name: string; docs: { id: string; docNo: string; days: number; balance: Decimal }[] }>();
  for (const d of docs) {
    const bal = D(d.grandTotal).sub(d.paidAmount.toString());
    if (bal.lte(0)) continue;
    const days = Math.round((Date.parse(today) - Date.parse(isoDate(d.dueDate!))) / 86400000);
    const c = byCustomer.get(d.customerId) ?? { name: d.customerName, docs: [] };
    c.docs.push({ id: d.id, docNo: d.docNo, days, balance: bal });
    byCustomer.set(d.customerId, c);
  }
  let sent = 0;
  for (const [, c] of byCustomer) {
    const max = Math.max(...c.docs.map((x) => x.days));
    if (![1, 7, 15, 30].includes(max) && !(max > 30 && max % 7 === 2)) continue;
    const total = c.docs.reduce((s, x) => s.add(x.balance), D(0));
    await notifyRole(prisma, companyId, "accounts", { title: `Follow up ${c.name}: ₹${total.toFixed(0)} overdue`, body: c.docs.map((x) => `${x.docNo} (${x.days} d)`).join(", "), href: "/money/ageing", kind: max > 30 ? "overdue" : "attention", entity: "Customer" });
    sent++;
  }
  return { customers: byCustomer.size, reminders: sent };
}

/** Items below reorder level with nothing on order or indented: tell purchase. */
export async function reorderCheck(companyId: string) {
  const short = (await runMrp(companyId)).filter((s) => s.reason === "REORDER" && D(s.suggest).gt(0));
  if (short.length) await notifyRole(prisma, companyId, ["purchase", "stores"], { title: `${short.length} item(s) below reorder level`, body: short.slice(0, 6).map((s) => `${s.code} ${s.name}`).join(", "), href: "/make/mrp", entity: "Item" });
  return { items: short.length };
}

/** Work orders past due date that are not completed. */
export async function lateWorkOrders(companyId: string) {
  const late = await prisma.workOrder.findMany({ where: { companyId, status: { in: ["RELEASED", "IN_PROGRESS"] }, dueDate: { lt: new Date(`${todayIst()}T00:00:00Z`) } }, select: { id: true, docNo: true, description: true, dueDate: true, progressPct: true, customerName: true } });
  for (const w of late) {
    const exists = await prisma.notification.findFirst({ where: { entityId: w.id, readAt: null, title: { startsWith: `${w.docNo} is late` } } });
    if (!exists) await notifyRole(prisma, companyId, "production", { title: `${w.docNo} is late`, body: `${w.description}${w.customerName ? ` for ${w.customerName}` : ""} — due ${isoDate(w.dueDate!)}, ${w.progressPct}% done.`, href: `/make/work-orders/${w.id}`, kind: "overdue", entity: "WorkOrder", entityId: w.id });
  }
  return { late: late.length };
}
