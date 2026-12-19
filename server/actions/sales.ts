"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission, requireUser } from "../session";
import { convertDoc, decideApproval, docAction, reviseDoc, saveMilestones, saveSalesDoc, submitDoc } from "../services/sales-docs";
import { BusinessError } from "../services/types";
import { DOC_MODULE, DOC_ROUTE, docModule } from "@/lib/config";
import { canAccessDoc } from "@/lib/doc-access";
import type { z } from "zod";
import type { milestoneSchema, SalesDocInput } from "@/lib/schemas/sell";
import type { SalesDocType } from "@/lib/doc-status";
import { decidePurchaseApproval } from "../services/purchases";
import { PURCHASE_DOC_TYPES, PURCHASE_MODULE, PURCHASE_ROUTE, type PurchaseDocType } from "@/lib/purchase";
import { run, serviceCtx, type ActionResult } from "./_util";

async function docOf(id: string, companyId: string) {
  const d = await prisma.salesDoc.findFirst({ where: { id, companyId }, select: { id: true, docType: true, kind: true } });
  if (!d) throw new BusinessError("Document not found.");
  return d;
}

/** Guard by the module of the document itself (QTN → sell.quotation, …). */
async function guard(docId: string, action: Parameters<typeof requirePermission>[1]) {
  const me = await requireUser();
  const doc = await docOf(docId, me.companyId);
  const full = await requireUser();
  if (!canAccessDoc(full.permissions, doc.docType, doc.kind, action)) await requirePermission(docModule(doc.docType, doc.kind), action);
  return { user: full, doc };
}

function revalidateDoc(type: string, id?: string) {
  const base = DOC_ROUTE[type];
  if (base) revalidatePath(base);
  if (base && id) revalidatePath(`${base}/${id}`);
  revalidatePath("/today");
}

export async function saveSalesDocAction(input: SalesDocInput & { leadId?: string | null }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const me = await requireUser();
    const action = input.id ? "edit" : "create";
    const user = canAccessDoc(me.permissions, input.docType, input.kind, action) ? me : await requirePermission(docModule(input.docType, input.kind), action);
    const ctx = await serviceCtx(user);
    const doc = await prisma.$transaction((tx) => saveSalesDoc(ctx, input, tx), { timeout: 20000 });
    revalidateDoc(input.docType, doc.id);
    if (input.leadId) revalidatePath("/sell/leads");
    return { id: doc.id };
  });
}

export async function submitDocAction(id: string): Promise<ActionResult<{ status: string }>> {
  return run(async () => {
    const { user, doc } = await guard(id, "edit");
    const ctx = await serviceCtx(user);
    const res = await prisma.$transaction((tx) => submitDoc(ctx, id, tx), { timeout: 20000 });
    revalidateDoc(doc.docType, id);
    return { status: res.status };
  });
}

export async function decideApprovalAction(requestId: string, approve: boolean, comment?: string): Promise<ActionResult> {
  return run(async () => {
    const me = await requireUser();
    const req = await prisma.approvalRequest.findFirst({ where: { id: requestId, companyId: me.companyId } });
    if (!req) throw new BusinessError("Approval request not found.");
    if ((PURCHASE_DOC_TYPES as readonly string[]).includes(req.docType)) {
      const user = await requirePermission(PURCHASE_MODULE[req.docType as PurchaseDocType], "approve");
      const ctx = await serviceCtx(user);
      await prisma.$transaction((t) => decidePurchaseApproval({ ...ctx, roleKey: user.roleKey }, requestId, approve, comment, t), { timeout: 30000 });
      revalidatePath(`${PURCHASE_ROUTE[req.docType as PurchaseDocType]}/${req.docId}`);
      revalidatePath(PURCHASE_ROUTE[req.docType as PurchaseDocType]);
      revalidatePath("/today");
      return undefined;
    }
    const doc = await prisma.salesDoc.findUnique({ where: { id: req.docId }, select: { kind: true } });
    const user = await requirePermission(docModule(req.docType, doc?.kind), "approve");
    const ctx = await serviceCtx(user);
    await decideApproval({ ...ctx, roleKey: user.roleKey }, requestId, approve, comment);
    revalidateDoc(req.docType, req.docId);
    return undefined;
  });
}

export async function docActionAction(id: string, action: "markSent" | "markLost" | "cancel" | "close", reason?: string): Promise<ActionResult> {
  return run(async () => {
    const { user, doc } = await guard(id, action === "cancel" ? "cancel" : "edit");
    await docAction(await serviceCtx(user), id, action, reason);
    revalidateDoc(doc.docType, id);
    if (action === "markLost") revalidatePath("/sell/leads");
    return undefined;
  });
}

export async function reviseDocAction(id: string): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { user, doc } = await guard(id, "edit");
    const rev = await reviseDoc(await serviceCtx(user), id);
    revalidateDoc(doc.docType, id);
    return { id: rev.id };
  });
}

export async function convertDocAction(id: string, target: SalesDocType, selection?: { lineId: string; qty: string }[]): Promise<ActionResult<{ id: string; href: string }>> {
  return run(async () => {
    const { user, doc } = await guard(id, "view");
    if (!canAccessDoc(user.permissions, target, doc.kind, "create")) await requirePermission(docModule(target, doc.kind), "create");
    const created = await convertDoc(await serviceCtx(user), id, target, selection);
    revalidateDoc(doc.docType, id);
    revalidateDoc(target, created.id);
    return { id: created.id, href: `${DOC_ROUTE[target]}/${created.id}/edit` };
  });
}

export async function saveMilestonesAction(id: string, milestones: z.input<typeof milestoneSchema>[]): Promise<ActionResult> {
  return run(async () => {
    const { user, doc } = await guard(id, "edit");
    await saveMilestones(await serviceCtx(user), id, milestones);
    revalidateDoc(doc.docType, id);
    return undefined;
  });
}
