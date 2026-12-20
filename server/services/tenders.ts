import Decimal from "decimal.js";
import { z } from "zod";
import { writeAudit } from "../audit";
import { notifyRole } from "./notify";
import { addDays, isoDate, todayIst } from "@/lib/dates";
import { BusinessError, type ServiceCtx, type Tx } from "./types";
import { prisma } from "../db";

const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter rupees without commas.").or(z.literal(""));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const optDate = date.or(z.literal("")).optional().nullable();

export const tenderSchema = z.object({
  id: z.string().optional().nullable(),
  tenderNo: z.string().trim().min(2, "Enter the tender number.").max(80),
  title: z.string().trim().min(3, "Enter what the tender is for.").max(200),
  authority: z.string().trim().min(2, "Who issued it?").max(160),
  customerId: z.string().optional().nullable(),
  portal: z.string().trim().max(120).optional().nullable(),
  publishedOn: optDate,
  dueDate: date,
  estimatedValue: money,
  quotedValue: money.optional().nullable(),
  emdAmount: money,
  emdMode: z.enum(["DD", "BG", "ONLINE", "EXEMPT"]).optional().nullable(),
  emdRef: z.string().trim().max(80).optional().nullable(),
  bgNo: z.string().trim().max(80).optional().nullable(),
  bgBank: z.string().trim().max(120).optional().nullable(),
  bgAmount: money.optional().nullable(),
  bgExpiry: optDate,
  quotationId: z.string().optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});
export type TenderInput = z.input<typeof tenderSchema>;

export const TENDER_STATUS_LABEL: Record<string, string> = { PREPARING: "Preparing", SUBMITTED: "Submitted", WON: "Won", LOST: "Lost", CANCELLED: "Cancelled" };
const NEXT: Record<string, string[]> = { PREPARING: ["SUBMITTED", "CANCELLED"], SUBMITTED: ["WON", "LOST", "CANCELLED"], WON: [], LOST: [], CANCELLED: [] };

const d = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
const m = (s: string | null | undefined) => (s ? new Decimal(s).toFixed(2) : null);

export async function saveTender(ctx: ServiceCtx, input: TenderInput, tx: Tx) {
  const v = tenderSchema.parse(input);
  const fe: Record<string, string> = {};
  if (v.emdMode === "BG" && !v.bgNo) fe.bgNo = "Enter the bank guarantee number.";
  if (v.bgNo && !v.bgExpiry) fe.bgExpiry = "When does the guarantee expire?";
  if (v.publishedOn && v.publishedOn > v.dueDate) fe.dueDate = "Due date is before the published date.";
  if (Object.keys(fe).length) throw new BusinessError("Please fix the highlighted fields.", { fieldErrors: fe });
  if (v.customerId && !(await tx.customer.findFirst({ where: { id: v.customerId, companyId: ctx.companyId } }))) throw new BusinessError("Customer not found.");
  const data = {
    tenderNo: v.tenderNo, title: v.title, authority: v.authority, customerId: v.customerId || null, portal: v.portal || null,
    publishedOn: d(v.publishedOn), dueDate: d(v.dueDate)!, estimatedValue: m(v.estimatedValue) ?? "0", quotedValue: m(v.quotedValue),
    emdAmount: m(v.emdAmount) ?? "0", emdMode: v.emdMode || null, emdRef: v.emdRef || null, bgNo: v.bgNo || null, bgBank: v.bgBank || null,
    bgAmount: m(v.bgAmount), bgExpiry: d(v.bgExpiry), quotationId: v.quotationId || null, notes: v.notes || null, updatedById: ctx.user?.id,
  };
  if (v.id) {
    const before = await tx.tender.findFirst({ where: { id: v.id, companyId: ctx.companyId } });
    if (!before) throw new BusinessError("Tender not found.");
    if (["WON", "LOST", "CANCELLED"].includes(before.status) && before.emdRefundedOn) throw new BusinessError("This tender is closed.");
    const t = await tx.tender.update({ where: { id: v.id }, data });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "Tender", entityId: t.id, label: `${t.tenderNo} · ${t.title}`, before, after: data }, tx);
    return t;
  }
  const t = await tx.tender.create({ data: { ...data, companyId: ctx.companyId, branchId: ctx.branchId, createdById: ctx.user?.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "Tender", entityId: t.id, label: `${t.tenderNo} · ${t.title}`, after: data }, tx);
  return t;
}

export async function setTenderStatus(ctx: ServiceCtx, id: string, status: string, note: string | undefined, tx: Tx) {
  const t = await tx.tender.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!t) throw new BusinessError("Tender not found.");
  if (!NEXT[t.status]?.includes(status)) throw new BusinessError(`A ${TENDER_STATUS_LABEL[t.status]?.toLowerCase()} tender cannot be marked ${TENDER_STATUS_LABEL[status]?.toLowerCase() ?? status}.`);
  if (status === "SUBMITTED" && !t.quotedValue) throw new BusinessError("Enter the quoted value before marking it submitted.", { fieldErrors: { quotedValue: "Required" } });
  const notes = note ? [t.notes, `${todayIst()} ${TENDER_STATUS_LABEL[status]}: ${note}`].filter(Boolean).join("\n") : t.notes;
  const u = await tx.tender.update({ where: { id }, data: { status, notes, updatedById: ctx.user?.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "Tender", entityId: id, label: `${t.tenderNo}`, before: { status: t.status }, after: { status, note } }, tx);
  if ((status === "LOST" || status === "CANCELLED") && new Decimal(t.emdAmount).gt(0) && t.emdMode !== "EXEMPT") {
    await notifyRole(tx, ctx.companyId, ["accounts"], { kind: "attention", title: `Recover EMD on tender ${t.tenderNo}`, body: `₹${t.emdAmount.toString()} (${t.emdMode ?? "EMD"}) from ${t.authority}`, href: `/sell/tenders?id=${id}`, entity: "Tender", entityId: id });
  }
  return u;
}

export async function markEmdRefunded(ctx: ServiceCtx, id: string, on: string, tx: Tx) {
  const t = await tx.tender.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!t) throw new BusinessError("Tender not found.");
  if (t.emdRefundedOn) throw new BusinessError("EMD is already marked refunded.");
  if (on > todayIst()) throw new BusinessError("The refund date cannot be in the future.");
  await tx.tender.update({ where: { id }, data: { emdRefundedOn: d(on) } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "Tender", entityId: id, label: `${t.tenderNo}: EMD refunded ${on}` }, tx);
}

/** Worker: tenders due in 3 days and bank guarantees expiring in 15 days. */
export async function tenderAlerts() {
  const today = todayIst();
  const [due, bgs] = await Promise.all([
    prisma.tender.findMany({ where: { status: "PREPARING", dueDate: { gte: d(today)!, lte: d(addDays(today, 3))! } } }),
    prisma.tender.findMany({ where: { bgExpiry: { gte: d(today)!, lte: d(addDays(today, 15))! }, emdRefundedOn: null, status: { not: "CANCELLED" } } }),
  ]);
  let n = 0;
  for (const t of due) {
    const exists = await prisma.notification.findFirst({ where: { entityId: t.id, title: { startsWith: "Tender due" }, createdAt: { gte: d(today)! } } });
    if (exists) continue;
    await notifyRole(prisma, t.companyId, ["sales"], { kind: "overdue", title: `Tender due ${isoDate(t.dueDate)}: ${t.tenderNo}`, body: t.title, href: `/sell/tenders?id=${t.id}`, entity: "Tender", entityId: t.id });
    n++;
  }
  for (const t of bgs) {
    const exists = await prisma.notification.findFirst({ where: { entityId: t.id, title: { startsWith: "Bank guarantee" }, createdAt: { gte: d(addDays(today, -7))! } } });
    if (exists) continue;
    await notifyRole(prisma, t.companyId, ["accounts", "sales"], { kind: "attention", title: `Bank guarantee ${t.bgNo} expires ${isoDate(t.bgExpiry!)}`, body: `${t.tenderNo} · ${t.authority}: extend or recover it`, href: `/sell/tenders?id=${t.id}`, entity: "Tender", entityId: t.id });
    n++;
  }
  return { alerts: n };
}
