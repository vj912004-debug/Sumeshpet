"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission, requireUser } from "../session";
import { savePurchaseDoc, submitPurchaseDoc, purchaseAction, convertPurchaseDoc, saveRfqQuotes, awardRfq } from "../services/purchases";
import { BusinessError } from "../services/types";
import { PURCHASE_MODULE, PURCHASE_ROUTE, type PurchaseDocType } from "@/lib/purchase";
import type { PurchaseDocInput } from "@/lib/schemas/buy";
import { run, serviceCtx, type ActionResult } from "./_util";

async function docOf(id: string, companyId: string) {
  const d = await prisma.purchaseDoc.findFirst({ where: { id, companyId }, select: { id: true, docType: true } });
  if (!d) throw new BusinessError("Document not found.");
  return d as { id: string; docType: PurchaseDocType };
}
function refresh(t: string, id?: string) {
  const base = PURCHASE_ROUTE[t as PurchaseDocType];
  for (const p of [base, ...(id ? [`${base}/${id}`] : []), "/buy/stock", "/make/mrp", "/make/qc", "/today"]) revalidatePath(p);
}
const tx = <T,>(fn: (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(fn, { timeout: 30000 });

export async function savePurchaseDocAction(input: PurchaseDocInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission(PURCHASE_MODULE[input.docType as PurchaseDocType], input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const d = await tx((t) => savePurchaseDoc(ctx, input, t));
    refresh(d.docType, d.id);
    return { id: d.id };
  });
}

export async function submitPurchaseDocAction(id: string): Promise<ActionResult<{ status: string; approvalNeeded: string[] }>> {
  return run(async () => {
    const u = await requireUser();
    const doc = await docOf(id, u.companyId);
    const user = await requirePermission(PURCHASE_MODULE[doc.docType], doc.docType === "GRN" || doc.docType === "BILL" ? "create" : "edit");
    const ctx = await serviceCtx(user);
    const r = await tx((t) => submitPurchaseDoc(ctx, id, t));
    refresh(doc.docType, id);
    return { status: r.status, approvalNeeded: r.triggered.map((x) => x.reason) };
  });
}

export async function purchaseDocAction(id: string, action: "markSent" | "cancel" | "close", reason?: string): Promise<ActionResult> {
  return run(async () => {
    const u = await requireUser();
    const doc = await docOf(id, u.companyId);
    const user = await requirePermission(PURCHASE_MODULE[doc.docType], action === "cancel" ? "cancel" : "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => purchaseAction(ctx, id, action, reason, t));
    refresh(doc.docType, id);
    return undefined;
  });
}

export async function convertPurchaseDocAction(id: string, target: PurchaseDocType, opts?: { selection?: { lineId: string; qty: string }[]; vendorId?: string | null; rfqVendorIds?: string[] }): Promise<ActionResult<{ id: string; href: string }>> {
  return run(async () => {
    const user = await requirePermission(PURCHASE_MODULE[target], "create");
    const ctx = await serviceCtx(user);
    const d = await tx((t) => convertPurchaseDoc(ctx, id, target, opts ?? {}, t));
    refresh(target, d.id);
    const src = await docOf(id, user.companyId);
    refresh(src.docType, id);
    return { id: d.id, href: `${PURCHASE_ROUTE[target]}/${d.id}` };
  });
}

export async function saveRfqQuotesAction(rfqId: string, quotes: { vendorId: string; lineId: string; rate: string; leadDays?: number | null; remarks?: string | null }[]): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("buy.indent", "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => saveRfqQuotes(ctx, rfqId, quotes, t));
    refresh("RFQ", rfqId);
    return undefined;
  });
}

export async function awardRfqAction(rfqId: string, award: { lineId: string; vendorId: string }[]): Promise<ActionResult<{ purchaseOrders: { id: string; docNo: string }[] }>> {
  return run(async () => {
    const user = await requirePermission("buy.po", "create");
    const ctx = await serviceCtx(user);
    const pos = await tx((t) => awardRfq(ctx, rfqId, award, t));
    refresh("RFQ", rfqId); refresh("PO"); refresh("IND");
    return { purchaseOrders: pos.map((p) => ({ id: p.id, docNo: p.docNo })) };
  });
}
