"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "../db";
import { requirePermission } from "../session";
import { saveStockDoc, postStockDoc, cancelStockDoc, markGatePassReturned, type StockDocInput } from "../services/stock";
import { run, serviceCtx, type ActionResult } from "./_util";

const tx = <T,>(fn: (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(fn, { timeout: 30000 });
function refresh() { for (const p of ["/buy/stock", "/make/work-orders", "/make/mrp", "/today"]) revalidatePath(p); }

/** Save (and optionally post) a stock document in one go. */
export async function saveStockDocAction(input: StockDocInput, post = false): Promise<ActionResult<{ id: string; docNo: string }>> {
  return run(async () => {
    const user = await requirePermission("buy.stock", input.id ? "edit" : "create");
    if (input.docType === "ADJUST" && post) await requirePermission("buy.stock", "approve");
    const ctx = await serviceCtx(user);
    const d = await tx(async (t) => {
      const doc = await saveStockDoc(ctx, input, t);
      if (post) {
        if (doc.docType === "GATEPASS") await t.stockDoc.update({ where: { id: doc.id }, data: { status: "POSTED", postedAt: new Date(), postedByName: ctx.user?.name } });
        else await postStockDoc(ctx, doc.id, t);
      }
      return doc;
    });
    refresh();
    return { id: d.id, docNo: d.docNo };
  });
}

export async function postStockDocAction(id: string): Promise<ActionResult> {
  return run(async () => {
    const doc = await prisma.stockDoc.findUnique({ where: { id }, select: { docType: true } });
    const user = await requirePermission("buy.stock", doc?.docType === "ADJUST" ? "approve" : "create");
    const ctx = await serviceCtx(user);
    await tx(async (t) => {
      if (doc?.docType === "GATEPASS") {
        const d = await t.stockDoc.findFirst({ where: { id, companyId: ctx.companyId, status: "DRAFT" } });
        if (!d) throw new Error("Gate pass not found.");
        await t.stockDoc.update({ where: { id }, data: { status: "POSTED", postedAt: new Date(), postedByName: ctx.user?.name } });
      } else await postStockDoc(ctx, id, t);
    });
    refresh();
    return undefined;
  });
}

export async function cancelStockDocAction(id: string, reason: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("buy.stock", "cancel");
    const ctx = await serviceCtx(user);
    await tx((t) => cancelStockDoc(ctx, id, reason, t));
    refresh();
    return undefined;
  });
}

export async function gatePassReturnedAction(id: string): Promise<ActionResult> {
  return run(async () => {
    const user = await requirePermission("buy.stock", "edit");
    const ctx = await serviceCtx(user);
    await tx((t) => markGatePassReturned(ctx, id, t));
    refresh();
    return undefined;
  });
}
