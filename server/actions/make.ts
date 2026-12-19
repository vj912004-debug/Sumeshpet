"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission } from "../session";
import * as make from "../services/make";
import { run, serviceCtx, type ActionResult } from "./_util";

const tx = <T,>(fn: (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(fn, { timeout: 30000 });
function refresh(woId?: string | null) {
  for (const p of ["/make/work-orders", "/make/job-cards", "/make/qc", "/make/mrp", "/buy/stock", "/today", ...(woId ? [`/make/work-orders/${woId}`] : [])]) revalidatePath(p);
}

export async function saveBomAction(input: make.BomInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("make.bom", "edit");
    const ctx = await serviceCtx(user);
    const b = await tx((t) => make.saveBom(ctx, input, t));
    revalidatePath("/make/boms");
    return { id: b.id };
  });
}

export async function saveWorkOrderAction(input: make.WorkOrderInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("make.work-order", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const wo = await tx((t) => make.saveWorkOrder(ctx, input, t));
    refresh(wo.id);
    return { id: wo.id };
  });
}

export async function workOrdersFromSoAction(soId: string): Promise<ActionResult<{ ids: string[]; docNos: string[] }>> {
  return run(async () => {
    const user = await requirePermission("make.work-order", "create");
    const ctx = await serviceCtx(user);
    const wos = await tx((t) => make.workOrdersFromSo(ctx, soId, t));
    refresh();
    revalidatePath(`/sell/sales-orders/${soId}`);
    return { ids: wos.map((w) => w.id), docNos: wos.map((w) => w.docNo) };
  });
}

export async function reloadBomAction(woId: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("make.work-order", "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => make.reloadBom(ctx, woId, t));
    refresh(woId);
    return undefined;
  });
}

export async function saveOrderBomLineAction(woId: string, line: { id?: string; itemId: string; requiredQty: string; stage?: string | null; remove?: boolean }): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("make.work-order", "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => make.saveOrderBomLine(ctx, woId, line, t));
    refresh(woId);
    return undefined;
  });
}

export async function woTransitionAction(woId: string, to: "RELEASED" | "CLOSED" | "CANCELLED", reason?: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("make.work-order", to === "CANCELLED" ? "cancel" : to === "RELEASED" ? "approve" : "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => make.woTransition(ctx, woId, to, reason, t));
    refresh(woId);
    return undefined;
  });
}

export async function issueMaterialsAction(woId: string, kind: "ISSUE" | "RETURN", sel: { lineId: string; qty: string }[] | null): Promise<ActionResult<{ docNo: string }>> {
  return run(async () => {
    const user = await requirePermission("buy.stock", "create");
    const ctx = await serviceCtx(user);
    const d = await tx((t) => make.issueMaterials(ctx, woId, sel, kind, t));
    refresh(woId);
    return { docNo: d.docNo };
  });
}

export async function updateJobCardAction(cardId: string, u: make.JobCardUpdate): Promise<ActionResult<{ progressPct: number }>> {
  return run(async () => {
    const user = await requirePermission("make.job-card", "edit");
    const ctx = await serviceCtx(user);
    const r = await tx((t) => make.updateJobCard(ctx, cardId, u, t));
    const card = await prisma.productionJobCard.findUnique({ where: { id: cardId }, select: { workOrderId: true } });
    refresh(card?.workOrderId);
    return r;
  });
}

export async function saveQcAction(input: make.QcInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("make.qc", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const q = await tx((t) => make.saveQcInspection(ctx, input, t));
    refresh(q.workOrderId);
    if (q.purchaseDocId) { revalidatePath(`/buy/grn/${q.purchaseDocId}`); revalidatePath("/buy/grn"); }
    return { id: q.id };
  });
}

export async function saveTestCertAction(input: make.TestCertInput): Promise<ActionResult<{ id: string; result: string | null }>> {
  return run(async () => {
    const user = await requirePermission("make.qc", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const tc = await tx((t) => make.saveTestCertificate(ctx, input, t));
    refresh(input.workOrderId);
    return { id: tc.id, result: tc.result };
  });
}

export async function issueTestCertAction(id: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("make.qc", "approve");
    const ctx = await serviceCtx(user);
    await tx((t) => make.issueTestCertificate(ctx, id, t));
    const tc = await prisma.testCertificate.findUnique({ where: { id }, select: { workOrderId: true } });
    refresh(tc?.workOrderId);
    return undefined;
  });
}

export async function cancelTestCertAction(id: string, reason: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("make.qc", "cancel");
    const ctx = await serviceCtx(user);
    await tx((t) => make.cancelTestCertificate(ctx, id, reason, t));
    const tc = await prisma.testCertificate.findUnique({ where: { id }, select: { workOrderId: true } });
    refresh(tc?.workOrderId);
    return undefined;
  });
}

export async function completeWorkOrderAction(woId: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("make.work-order", "approve");
    const ctx = await serviceCtx(user);
    await tx((t) => make.completeWorkOrder(ctx, woId, t));
    refresh(woId);
    return undefined;
  });
}

export async function indentFromMrpAction(picks: { itemId: string; qty: string; workOrderId?: string | null }[]): Promise<ActionResult<{ id: string; docNo: string }>> {
  return run(async () => {
    const user = await requirePermission("buy.indent", "create");
    const ctx = await serviceCtx(user);
    const ind = await tx((t) => make.indentFromMrp(ctx, picks, t));
    revalidatePath("/make/mrp"); revalidatePath("/buy/indents");
    return { id: ind.id, docNo: ind.docNo };
  });
}
