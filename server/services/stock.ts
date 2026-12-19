import Decimal from "decimal.js";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { stockIn, stockOut, StockError, countDifference, STOCK_DOC_LABEL, STOCK_DOC_PREFIX, isStocked } from "@/lib/stock";
import { isoDate, todayIst } from "@/lib/dates";
import { BusinessError, type ServiceCtx, type Tx } from "./types";

const toDate = (s: string) => new Date(`${s}T00:00:00Z`);

export type Movement = {
  itemId: string; locationId: string; date?: string;
  /** positive = in, negative = out */
  qty: Decimal.Value;
  /** required for receipts; outs use the running average */
  rate?: Decimal.Value | null;
  refType: string; refId: string; refNo: string; refLineId?: string | null; workOrderId?: string | null; serialNo?: string | null; note?: string | null;
};

/**
 * Post one stock movement and update the running balance under a row lock, so two
 * issues of the last unit can never both succeed. Returns the valued movement.
 */
export async function moveStock(tx: Tx, ctx: ServiceCtx, m: Movement) {
  const q = new Decimal(m.qty);
  if (q.eq(0)) return null;
  const [item, loc] = await Promise.all([
    tx.item.findFirst({ where: { id: m.itemId, companyId: ctx.companyId }, select: { code: true, name: true, type: true, standardCost: true } }),
    tx.location.findFirst({ where: { id: m.locationId, companyId: ctx.companyId }, select: { name: true, allowNegative: true } }),
  ]);
  if (!item) throw new BusinessError("Item not found.");
  if (!loc) throw new BusinessError("Stock location not found.");
  if (!isStocked(item.type)) return null;

  await tx.stockBalance.upsert({ where: { itemId_locationId: { itemId: m.itemId, locationId: m.locationId } }, create: { companyId: ctx.companyId, itemId: m.itemId, locationId: m.locationId }, update: {} });
  const rows = await tx.$queryRaw<{ id: string; qty: Prisma.Decimal; value: Prisma.Decimal }[]>`SELECT id, qty, value FROM "StockBalance" WHERE "itemId" = ${m.itemId} AND "locationId" = ${m.locationId} FOR UPDATE`;
  const bal = { qty: rows[0]!.qty.toString(), value: rows[0]!.value.toString() };
  let moved;
  try {
    moved = q.gt(0)
      ? stockIn(bal, q, m.rate ?? item.standardCost.toString())
      : stockOut(bal, q.abs(), { allowNegative: loc.allowNegative, itemLabel: `${item.code} ${item.name} at ${loc.name}`, fallbackRate: item.standardCost.toString() });
  } catch (e) {
    if (e instanceof StockError) throw new BusinessError(e.message);
    throw e;
  }
  await tx.stockBalance.update({ where: { id: rows[0]!.id }, data: { qty: moved.qty, value: moved.value } });
  return tx.stockLedger.create({
    data: {
      companyId: ctx.companyId, fyId: ctx.fyId, createdById: ctx.user?.id, itemId: m.itemId, locationId: m.locationId, date: toDate(m.date ?? todayIst()),
      qtyIn: q.gt(0) ? q.toFixed(3) : "0", qtyOut: q.lt(0) ? q.abs().toFixed(3) : "0", rate: moved.rate, value: q.gt(0) ? moved.movedValue : `-${moved.movedValue}`,
      balanceQty: moved.qty, balanceValue: moved.value, refType: m.refType, refId: m.refId, refNo: m.refNo, refLineId: m.refLineId ?? null,
      workOrderId: m.workOrderId ?? null, serialNo: m.serialNo ?? null, note: m.note ?? null,
    },
  });
}

/** Undo every movement of a document by posting the opposite movement at the same rate. */
export async function reverseStock(tx: Tx, ctx: ServiceCtx, refId: string, note: string) {
  const rows = await tx.stockLedger.findMany({ where: { refId, refType: { not: "REVERSAL" } }, orderBy: { createdAt: "asc" } });
  const already = await tx.stockLedger.count({ where: { refId, refType: "REVERSAL" } });
  if (already) return;
  // reverse ins first would make outs fail; reverse in the opposite order of posting
  for (const r of rows.reverse()) {
    const net = new Decimal(r.qtyIn.toString()).sub(r.qtyOut.toString());
    await moveStock(tx, ctx, { itemId: r.itemId, locationId: r.locationId, qty: net.neg(), rate: r.rate.toString(), refType: "REVERSAL", refId, refNo: r.refNo, refLineId: r.refLineId, workOrderId: r.workOrderId, serialNo: r.serialNo, note });
  }
}

export async function defaultLocation(tx: Tx, companyId: string, kind: "STORE" | "FG" | "WIP" | "RENTAL_YARD" = "STORE") {
  return (await tx.location.findFirst({ where: { companyId, kind, isActive: true }, orderBy: { code: "asc" } })) ?? (await tx.location.findFirst({ where: { companyId, isActive: true }, orderBy: { code: "asc" } }));
}

export async function balanceOf(tx: Tx, itemId: string, locationId?: string) {
  const r = await tx.stockBalance.aggregate({ where: { itemId, ...(locationId ? { locationId } : {}) }, _sum: { qty: true, value: true } });
  return { qty: r._sum.qty?.toString() ?? "0", value: r._sum.value?.toString() ?? "0" };
}

// ── Stock documents (issue, return, transfer, adjustment, gate pass) ──

export type StockDocInput = {
  id?: string;
  docType: "ISSUE" | "RETURN" | "TRANSFER" | "ADJUST" | "GATEPASS";
  docDate: string;
  fromLocationId?: string | null;
  toLocationId?: string | null;
  workOrderId?: string | null;
  vendorId?: string | null;
  partyName?: string | null;
  returnable?: boolean;
  expectedReturn?: string | null;
  purpose?: string | null;
  vehicleNo?: string | null;
  reason?: string | null;
  lines: { itemId: string; qty: string; countedQty?: string | null; serialNo?: string | null; note?: string | null; orderBomLineId?: string | null }[];
};

export async function saveStockDoc(ctx: ServiceCtx, d: StockDocInput, tx: Tx = prisma) {
  if (!d.lines.length) throw new BusinessError("Add at least one item.");
  const need = { ISSUE: ["from"], RETURN: ["to"], TRANSFER: ["from", "to"], ADJUST: ["from"], GATEPASS: [] as string[] }[d.docType];
  if (need.includes("from") && !d.fromLocationId) throw new BusinessError("Pick the location.", { fieldErrors: { fromLocationId: "Required" } });
  if (need.includes("to") && !d.toLocationId) throw new BusinessError("Pick the location.", { fieldErrors: { toLocationId: "Required" } });
  if (d.docType === "TRANSFER" && d.fromLocationId === d.toLocationId) throw new BusinessError("From and to locations must differ.");
  if (d.docType === "GATEPASS" && !d.partyName?.trim()) throw new BusinessError("Who is taking the goods out?", { fieldErrors: { partyName: "Required" } });
  if (d.docType === "ADJUST" && !d.reason?.trim()) throw new BusinessError("Give a reason for the adjustment.", { fieldErrors: { reason: "Required" } });
  const items = await tx.item.findMany({ where: { id: { in: d.lines.map((l) => l.itemId) }, companyId: ctx.companyId }, include: { uom: true } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines = await Promise.all(d.lines.map(async (l, i) => {
    const it = byId.get(l.itemId);
    if (!it) throw new BusinessError(`Line ${i + 1}: item not found.`);
    let qty = new Decimal(l.qty || 0);
    let systemQty: string | null = null;
    if (d.docType === "ADJUST") {
      systemQty = (await balanceOf(tx, it.id, d.fromLocationId!)).qty;
      if (l.countedQty == null || l.countedQty === "") throw new BusinessError(`Line ${i + 1}: enter the counted quantity.`);
      qty = new Decimal(countDifference(systemQty, l.countedQty));
    } else if (qty.lte(0)) throw new BusinessError(`Line ${i + 1}: quantity must be more than zero.`);
    return { lineNo: i + 1, itemId: it.id, description: it.name, uomCode: it.uom.code, qty: qty.toFixed(3), systemQty, countedQty: d.docType === "ADJUST" ? l.countedQty! : null, serialNo: l.serialNo || null, note: l.note || null, orderBomLineId: l.orderBomLineId || null };
  }));
  const header = {
    docDate: toDate(d.docDate), fromLocationId: d.fromLocationId || null, toLocationId: d.toLocationId || null, workOrderId: d.workOrderId || null,
    vendorId: d.vendorId || null, partyName: d.partyName || null, returnable: !!d.returnable, expectedReturn: d.expectedReturn ? toDate(d.expectedReturn) : null,
    purpose: d.purpose || null, vehicleNo: d.vehicleNo || null, reason: d.reason || null,
  };
  if (d.id) {
    const before = await tx.stockDoc.findFirst({ where: { id: d.id, companyId: ctx.companyId } });
    if (!before) throw new BusinessError("Document not found.");
    if (before.status !== "DRAFT") throw new BusinessError("Only drafts can be edited.");
    await tx.stockDocLine.deleteMany({ where: { docId: before.id } });
    return tx.stockDoc.update({ where: { id: before.id }, data: { ...header, updatedById: ctx.user?.id, lines: { create: lines } } });
  }
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: STOCK_DOC_PREFIX[d.docType]!, fyId: ctx.fyId }, tx);
  const doc = await tx.stockDoc.create({ data: { ...header, docType: d.docType, docNo, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, lines: { create: lines } } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "StockDoc", entityId: doc.id, label: `${STOCK_DOC_LABEL[d.docType]} ${docNo}` }, tx);
  return doc;
}

/** Post: move the stock. Issues against a work order update the order BOM's issued quantity. */
export async function postStockDoc(ctx: ServiceCtx, id: string, tx: Tx) {
  const doc = await tx.stockDoc.findFirst({ where: { id, companyId: ctx.companyId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  if (!doc) throw new BusinessError("Document not found.");
  if (doc.status !== "DRAFT") throw new BusinessError("This document is already posted.");
  const date = isoDate(doc.docDate);
  const base = { refId: doc.id, refNo: doc.docNo, date, workOrderId: doc.workOrderId };
  for (const l of doc.lines) {
    const ref = { ...base, refLineId: l.id, serialNo: l.serialNo, itemId: l.itemId };
    if (doc.docType === "ISSUE") {
      const mv = await moveStock(tx, ctx, { ...ref, refType: "ISSUE", locationId: doc.fromLocationId!, qty: new Decimal(l.qty.toString()).neg() });
      await tx.stockDocLine.update({ where: { id: l.id }, data: { rate: mv?.rate ?? null } });
    } else if (doc.docType === "RETURN") {
      // returns come back at the work order's average issue rate (or the item's standard cost)
      const issued = doc.workOrderId ? await tx.stockLedger.aggregate({ where: { workOrderId: doc.workOrderId, itemId: l.itemId, refType: "ISSUE" }, _sum: { qtyOut: true, value: true } }) : null;
      const q = issued?._sum.qtyOut ? new Decimal(issued._sum.qtyOut.toString()) : new Decimal(0);
      const rate = q.gt(0) ? new Decimal(issued!._sum.value!.toString()).abs().div(q) : null;
      if (doc.workOrderId) {
        const returnedBefore = await tx.stockLedger.aggregate({ where: { workOrderId: doc.workOrderId, itemId: l.itemId, refType: "RETURN" }, _sum: { qtyIn: true } });
        const open = q.sub(returnedBefore._sum.qtyIn?.toString() ?? 0);
        if (new Decimal(l.qty.toString()).gt(open)) throw new BusinessError(`${l.description}: only ${open.toString()} was issued to this work order and not yet returned.`);
      }
      const mv = await moveStock(tx, ctx, { ...ref, refType: "RETURN", locationId: doc.toLocationId!, qty: l.qty.toString(), rate });
      await tx.stockDocLine.update({ where: { id: l.id }, data: { rate: mv?.rate ?? null } });
    } else if (doc.docType === "TRANSFER") {
      const out = await moveStock(tx, ctx, { ...ref, refType: "TRANSFER", locationId: doc.fromLocationId!, qty: new Decimal(l.qty.toString()).neg() });
      await moveStock(tx, ctx, { ...ref, refType: "TRANSFER", locationId: doc.toLocationId!, qty: l.qty.toString(), rate: out?.rate ?? null });
      await tx.stockDocLine.update({ where: { id: l.id }, data: { rate: out?.rate ?? null } });
    } else if (doc.docType === "ADJUST") {
      if (!new Decimal(l.qty.toString()).eq(0)) await moveStock(tx, ctx, { ...ref, refType: "ADJUST", locationId: doc.fromLocationId!, qty: l.qty.toString(), note: doc.reason });
    }
    if (l.orderBomLineId && (doc.docType === "ISSUE" || doc.docType === "RETURN")) {
      const sign = doc.docType === "ISSUE" ? 1 : -1;
      const ob = await tx.orderBomLine.findUnique({ where: { id: l.orderBomLineId } });
      if (ob) await tx.orderBomLine.update({ where: { id: ob.id }, data: { issuedQty: Decimal.max(0, new Decimal(ob.issuedQty.toString()).add(new Decimal(l.qty.toString()).mul(sign))).toFixed(3) } });
    }
  }
  await tx.stockDoc.update({ where: { id: doc.id }, data: { status: "POSTED", postedAt: new Date(), postedByName: ctx.user?.name } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "StockDoc", entityId: doc.id, label: `${STOCK_DOC_LABEL[doc.docType]} ${doc.docNo}`, before: { status: "DRAFT" }, after: { status: "POSTED" } }, tx);
  return doc;
}

export async function cancelStockDoc(ctx: ServiceCtx, id: string, reason: string, tx: Tx) {
  if (!reason.trim()) throw new BusinessError("A reason is required to cancel.");
  const doc = await tx.stockDoc.findFirst({ where: { id, companyId: ctx.companyId }, include: { lines: true } });
  if (!doc) throw new BusinessError("Document not found.");
  if (doc.status === "CANCELLED") throw new BusinessError("Already cancelled.");
  if (doc.status === "POSTED") {
    await reverseStock(tx, ctx, doc.id, `Cancelled: ${reason}`);
    for (const l of doc.lines) if (l.orderBomLineId && (doc.docType === "ISSUE" || doc.docType === "RETURN")) {
      const ob = await tx.orderBomLine.findUnique({ where: { id: l.orderBomLineId } });
      const sign = doc.docType === "ISSUE" ? -1 : 1;
      if (ob) await tx.orderBomLine.update({ where: { id: ob.id }, data: { issuedQty: Decimal.max(0, new Decimal(ob.issuedQty.toString()).add(new Decimal(l.qty.toString()).mul(sign))).toFixed(3) } });
    }
  }
  await tx.stockDoc.update({ where: { id: doc.id }, data: { status: "CANCELLED", cancelledReason: reason } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "StockDoc", entityId: doc.id, label: `${STOCK_DOC_LABEL[doc.docType]} ${doc.docNo}`, before: { status: doc.status }, after: { status: "CANCELLED", reason } }, tx);
}

export async function markGatePassReturned(ctx: ServiceCtx, id: string, tx: Tx) {
  const doc = await tx.stockDoc.findFirst({ where: { id, companyId: ctx.companyId, docType: "GATEPASS" } });
  if (!doc) throw new BusinessError("Gate pass not found.");
  if (!doc.returnable) throw new BusinessError("This gate pass is non-returnable.");
  if (doc.status !== "POSTED") throw new BusinessError("Only an issued gate pass can be marked returned.");
  await tx.stockDoc.update({ where: { id }, data: { status: "RETURNED", returnedAt: new Date() } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "StockDoc", entityId: id, label: `Gate pass ${doc.docNo}`, before: { status: "POSTED" }, after: { status: "RETURNED" } }, tx);
}
