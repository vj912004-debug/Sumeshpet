import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { explodeBom, netRequirements, type BomMap, type Supply } from "@/lib/mrp";
import { jobCost, workOrderProgress } from "@/lib/costing";
import { woAssertMove, PRODUCTION_STAGES, STAGE_LABEL, QC_TEMPLATES, testCertResult, serialNumbers, WO_STATUS_LABEL } from "@/lib/make";
import { isoDate, todayIst, addDays } from "@/lib/dates";
import { isStocked } from "@/lib/stock";
import { moveStock, defaultLocation, saveStockDoc, postStockDoc } from "./stock";
import { savePurchaseDoc, applyIncomingQc } from "./purchases";
import { linkDocs } from "./chain";
import { notifyRole } from "./notify";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

// ── BOM templates (with engineering change notes) ────────────

export type BomInput = { itemId: string; name?: string | null; labourHours: string; notes?: string | null; reason?: string | null; lines: { itemId: string; qty: string; stage?: string | null; altItemIds?: string[]; note?: string | null }[] };

/** Save a BOM. Changing a BOM that exists bumps its version and records an ECN with the line differences. */
export async function saveBom(ctx: ServiceCtx, input: BomInput, tx: Tx = prisma) {
  const item = await tx.item.findFirst({ where: { id: input.itemId, companyId: ctx.companyId } });
  if (!item) throw new BusinessError("Item not found.");
  if (!["FINISHED", "BOUGHT_OUT", "SPARE"].includes(item.type) && !item.isConfigurable) throw new BusinessError("A BOM is made for a finished machine or a sub-assembly.");
  if (!input.lines.length) throw new BusinessError("Add at least one component.");
  const comps = await tx.item.findMany({ where: { id: { in: input.lines.map((l) => l.itemId) }, companyId: ctx.companyId } });
  input.lines.forEach((l, i) => {
    if (!comps.some((c) => c.id === l.itemId)) throw new BusinessError(`Line ${i + 1}: item not found.`);
    if (l.itemId === input.itemId) throw new BusinessError(`Line ${i + 1}: a machine cannot be its own component.`);
    if (D(l.qty).lte(0)) throw new BusinessError(`Line ${i + 1}: quantity must be more than zero.`);
  });
  if (new Set(input.lines.map((l) => l.itemId)).size !== input.lines.length) throw new BusinessError("Each component may appear once; add the quantities together.");
  // loops through sub-assemblies are refused
  const all = await tx.bomTemplate.findMany({ where: { companyId: ctx.companyId, isActive: true }, include: { lines: true } });
  const map: BomMap = new Map(all.map((b) => [b.itemId, { lines: b.lines.map((l) => ({ itemId: l.itemId, qty: l.qty.toString() })) }]));
  map.set(input.itemId, { lines: input.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })) });
  try { explodeBom(input.itemId, 1, map); } catch (e) { throw new BusinessError((e as Error).message); }

  const lines = input.lines.map((l, i) => ({ lineNo: i + 1, itemId: l.itemId, qty: D(l.qty).toFixed(3), stage: l.stage || null, altItemIds: l.altItemIds ?? [], note: l.note || null }));
  const existing = await tx.bomTemplate.findUnique({ where: { companyId_itemId: { companyId: ctx.companyId, itemId: input.itemId } }, include: { lines: true } });
  if (!existing) {
    const bom = await tx.bomTemplate.create({ data: { companyId: ctx.companyId, createdById: ctx.user?.id, itemId: item.id, name: input.name || item.name, labourHours: input.labourHours || "0", notes: emptyToNull(input.notes), lines: { create: lines } } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "BomTemplate", entityId: bom.id, label: `BOM ${item.code}`, after: { components: lines.length } }, tx);
    return bom;
  }
  const name = (id: string) => comps.find((c) => c.id === id)?.name ?? id;
  const changes: { kind: "ADDED" | "REMOVED" | "CHANGED"; item: string; from?: string; to?: string }[] = [];
  for (const l of lines) {
    const old = existing.lines.find((o) => o.itemId === l.itemId);
    if (!old) changes.push({ kind: "ADDED", item: name(l.itemId), to: l.qty });
    else if (!D(old.qty).eq(l.qty) || (old.stage ?? null) !== l.stage) changes.push({ kind: "CHANGED", item: name(l.itemId), from: `${D(old.qty).toString()}${old.stage ? ` · ${old.stage}` : ""}`, to: `${D(l.qty).toString()}${l.stage ? ` · ${l.stage}` : ""}` });
  }
  const removed = existing.lines.filter((o) => !lines.some((l) => l.itemId === o.itemId));
  if (removed.length) {
    const names = await tx.item.findMany({ where: { id: { in: removed.map((r) => r.itemId) } }, select: { id: true, name: true } });
    for (const r of removed) changes.push({ kind: "REMOVED", item: names.find((n) => n.id === r.itemId)?.name ?? r.itemId, from: D(r.qty).toString() });
  }
  if (!D(existing.labourHours).eq(input.labourHours || 0)) changes.push({ kind: "CHANGED", item: "Labour hours", from: D(existing.labourHours).toString(), to: D(input.labourHours || 0).toString() });
  if (!changes.length) {
    return tx.bomTemplate.update({ where: { id: existing.id }, data: { name: input.name || existing.name, notes: emptyToNull(input.notes) } });
  }
  if (!input.reason?.trim()) throw new BusinessError("Give a reason for the engineering change.", { fieldErrors: { reason: "Required for a change" } });
  const version = existing.version + 1;
  const ecnNo = `ECN-${item.code}-${String(version).padStart(2, "0")}`;
  await tx.bomTemplateLine.deleteMany({ where: { bomId: existing.id } });
  const bom = await tx.bomTemplate.update({ where: { id: existing.id }, data: { version, name: input.name || existing.name, labourHours: input.labourHours || "0", notes: emptyToNull(input.notes), updatedById: ctx.user?.id, lines: { create: lines } } });
  await tx.bomChange.create({ data: { bomId: bom.id, ecnNo, version, reason: input.reason.trim(), changes, userId: ctx.user?.id, userName: ctx.user?.name } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "BomTemplate", entityId: bom.id, label: `BOM ${item.code} → v${version} (${ecnNo})`, after: { reason: input.reason, changes: changes.length } }, tx);
  // open (draft) work orders keep their copy; tell production
  const drafts = await tx.workOrder.count({ where: { companyId: ctx.companyId, itemId: item.id, status: "DRAFT" } });
  if (drafts) await notifyRole(tx, ctx.companyId, "production", { title: `${ecnNo}: BOM of ${item.name} changed`, body: `${drafts} draft work order(s) still use the earlier BOM. Reload the BOM on them if the change applies.`, href: "/make/boms", entity: "BomTemplate", entityId: bom.id });
  return bom;
}

/** Where-used: BOMs (and open work orders) that consume this item. */
export async function whereUsed(companyId: string, itemId: string, tx: Tx = prisma) {
  const [boms, wos] = await Promise.all([
    tx.bomTemplateLine.findMany({ where: { OR: [{ itemId }, { altItemIds: { has: itemId } }], bom: { companyId } }, include: { bom: { include: { item: { select: { code: true, name: true } } } } } }),
    tx.orderBomLine.findMany({ where: { itemId, workOrder: { companyId, status: { in: ["DRAFT", "RELEASED", "IN_PROGRESS"] } } }, include: { workOrder: { select: { id: true, docNo: true, status: true } } } }),
  ]);
  return {
    boms: boms.map((l) => ({ bomId: l.bomId, itemCode: l.bom.item.code, itemName: l.bom.item.name, qty: l.qty.toString(), asAlternate: l.itemId !== itemId, version: l.bom.version })),
    workOrders: wos.map((l) => ({ id: l.workOrder.id, docNo: l.workOrder.docNo, status: l.workOrder.status, required: l.requiredQty.toString(), issued: l.issuedQty.toString() })),
  };
}

async function bomMap(tx: Tx, companyId: string): Promise<BomMap> {
  const all = await tx.bomTemplate.findMany({ where: { companyId, isActive: true }, include: { lines: true, item: { select: { name: true } } } });
  return new Map(all.map((b) => [b.itemId, { name: b.item.name, lines: b.lines.map((l) => ({ itemId: l.itemId, qty: l.qty.toString(), stage: l.stage, altItemIds: l.altItemIds })) }]));
}

// ── Work orders ──────────────────────────────────────────────

export type WorkOrderInput = { id?: string; docDate: string; itemId: string; qty: string; dueDate?: string | null; priority?: string; soId?: string | null; soLineId?: string | null; storeLocationId?: string | null; fgLocationId?: string | null; labourRate?: string | null; overheadPct?: string | null; notes?: string | null };

async function orderBomFor(tx: Tx, companyId: string, itemId: string, qty: Decimal.Value) {
  const map = await bomMap(tx, companyId);
  if (!map.has(itemId)) return { lines: [], labourHours: new Decimal(0) };
  const req = explodeBom(itemId, qty, map);
  const items = await tx.item.findMany({ where: { id: { in: req.map((r) => r.itemId) } }, include: { uom: true } });
  const bom = await tx.bomTemplate.findUnique({ where: { companyId_itemId: { companyId, itemId } } });
  return {
    labourHours: D(bom?.labourHours).mul(qty),
    lines: req.map((r, i) => {
      const it = items.find((x) => x.id === r.itemId)!;
      return { lineNo: i + 1, itemId: r.itemId, description: it.name, uomCode: it.uom.code, qtyPer: r.qtyPer, requiredQty: r.qty, stdRate: it.standardCost.toString(), path: r.path, stage: r.stage, altItemIds: r.altItemIds };
    }),
  };
}

async function jobCardsFor(tx: Tx, ctx: ServiceCtx, labourHours: Decimal) {
  const cards = [];
  for (const [i, s] of PRODUCTION_STAGES.entries()) {
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "OP", fyId: ctx.fyId }, tx);
    cards.push({ companyId: ctx.companyId, docNo, seq: i + 1, stage: s.stage, plannedHours: labourHours.mul(s.share).div(100).toDecimalPlaces(1).toString(), outsourced: !!s.outsourcedByDefault });
  }
  return cards;
}

export async function saveWorkOrder(ctx: ServiceCtx, input: WorkOrderInput, tx: Tx = prisma) {
  const item = await tx.item.findFirst({ where: { id: input.itemId, companyId: ctx.companyId } });
  if (!item) throw new BusinessError("Pick the machine to build.", { fieldErrors: { itemId: "Required" } });
  const qty = D(input.qty);
  if (qty.lte(0) || !qty.isInteger()) throw new BusinessError("Build quantity is a whole number of machines.", { fieldErrors: { qty: "Whole number" } });
  let so = null as null | { id: string; docNo: string; customerName: string | null };
  if (input.soId) {
    so = await tx.salesDoc.findFirst({ where: { id: input.soId, companyId: ctx.companyId, docType: "SO" }, select: { id: true, docNo: true, customerName: true, status: true } });
    if (!so) throw new BusinessError("Sales order not found.");
  }
  const store = input.storeLocationId || (await defaultLocation(tx, ctx.companyId, "STORE"))?.id || null;
  const fg = input.fgLocationId || (await defaultLocation(tx, ctx.companyId, "FG"))?.id || null;
  const header = {
    docDate: toDate(input.docDate)!, itemId: item.id, description: item.name, qty: qty.toFixed(3), dueDate: toDate(input.dueDate), priority: input.priority || "NORMAL",
    soId: so?.id ?? null, soLineId: input.soLineId || null, soNo: so?.docNo ?? null, customerName: so?.customerName ?? null, storeLocationId: store, fgLocationId: fg,
    labourRate: input.labourRate || "450", overheadPct: input.overheadPct || "10", notes: emptyToNull(input.notes),
  };
  if (input.id) {
    const before = await tx.workOrder.findFirst({ where: { id: input.id, companyId: ctx.companyId } });
    if (!before) throw new BusinessError("Work order not found.");
    if (before.status !== "DRAFT") throw new BusinessError("Only a draft work order can be edited.");
    const reBom = before.itemId !== item.id || !D(before.qty).eq(qty);
    const wo = await tx.workOrder.update({ where: { id: before.id }, data: { ...header, updatedById: ctx.user?.id } });
    if (reBom) await reloadBom(ctx, wo.id, tx);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "WorkOrder", entityId: wo.id, label: `WO ${wo.docNo}`, before: { qty: before.qty.toString(), dueDate: before.dueDate }, after: { qty: wo.qty.toString(), dueDate: wo.dueDate } }, tx);
    return wo;
  }
  const { lines, labourHours } = await orderBomFor(tx, ctx.companyId, item.id, qty);
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "WO", fyId: ctx.fyId }, tx);
  const wo = await tx.workOrder.create({ data: { ...header, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, docNo, bom: { create: lines }, jobCards: { create: await jobCardsFor(tx, ctx, labourHours) } } });
  if (so) await linkDocs(tx, ctx.companyId, { type: "SO", id: so.id, no: so.docNo }, { type: "WO", id: wo.id, no: wo.docNo });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "WorkOrder", entityId: wo.id, label: `WO ${docNo} · ${item.name} × ${qty.toString()}`, after: { so: so?.docNo ?? null, components: lines.length } }, tx);
  if (!lines.length) await notifyRole(tx, ctx.companyId, "production", { title: `${docNo} has no BOM`, body: `${item.name} has no BOM template. Add the components before releasing.`, href: `/make/work-orders/${wo.id}`, kind: "attention", entity: "WorkOrder", entityId: wo.id });
  return wo;
}

/** Work orders for every machine line of a sales order not yet covered by one. */
export async function workOrdersFromSo(ctx: ServiceCtx, soId: string, tx: Tx) {
  const so = await tx.salesDoc.findFirst({ where: { id: soId, companyId: ctx.companyId, docType: "SO" }, include: { lines: { include: { item: true } } } });
  if (!so) throw new BusinessError("Sales order not found.");
  if (!["APPROVED", "PARTIALLY_CONVERTED", "CONVERTED"].includes(so.status)) throw new BusinessError("Approve the sales order before planning production.");
  const existing = await tx.workOrder.findMany({ where: { soId, status: { not: "CANCELLED" } } });
  const made = [];
  for (const l of so.lines) {
    if (!l.item || l.item.type !== "FINISHED") continue;
    const planned = existing.filter((w) => w.soLineId === l.id).reduce((s, w) => s.add(w.qty.toString()), new Decimal(0));
    const open = D(l.qty).sub(planned);
    if (open.lte(0)) continue;
    const terms = so.deliveryTerms?.match(/(\d+)\s*(weeks?|days?)/i);
    const due = terms ? addDays(isoDate(so.docDate), Number(terms[1]) * (terms[2]!.toLowerCase().startsWith("week") ? 7 : 1)) : addDays(todayIst(), 42);
    made.push(await saveWorkOrder(ctx, { docDate: todayIst(), itemId: l.item.id, qty: open.toString(), soId: so.id, soLineId: l.id, dueDate: due, notes: l.description !== l.item.name ? l.description : null }, tx));
  }
  if (!made.length) throw new BusinessError("Every machine on this order already has a work order.");
  return made;
}

export async function reloadBom(ctx: ServiceCtx, woId: string, tx: Tx) {
  const wo = await tx.workOrder.findFirst({ where: { id: woId, companyId: ctx.companyId } });
  if (!wo) throw new BusinessError("Work order not found.");
  if (wo.status !== "DRAFT") throw new BusinessError("The BOM is frozen once the work order is released.");
  const { lines, labourHours } = await orderBomFor(tx, ctx.companyId, wo.itemId, wo.qty.toString());
  await tx.orderBomLine.deleteMany({ where: { workOrderId: wo.id } });
  await tx.orderBomLine.createMany({ data: lines.map((l) => ({ ...l, workOrderId: wo.id })) });
  const cards = await tx.productionJobCard.findMany({ where: { workOrderId: wo.id } });
  for (const c of cards) {
    const share = PRODUCTION_STAGES.find((s) => s.stage === c.stage)?.share ?? 0;
    await tx.productionJobCard.update({ where: { id: c.id }, data: { plannedHours: labourHours.mul(share).div(100).toDecimalPlaces(1).toString() } });
  }
}

/** Edit one line of a draft order BOM (substitute, change qty, add, remove). */
export async function saveOrderBomLine(ctx: ServiceCtx, woId: string, line: { id?: string; itemId: string; requiredQty: string; stage?: string | null; remove?: boolean }, tx: Tx) {
  const wo = await tx.workOrder.findFirst({ where: { id: woId, companyId: ctx.companyId }, include: { bom: true } });
  if (!wo) throw new BusinessError("Work order not found.");
  if (wo.status !== "DRAFT") throw new BusinessError("The BOM is frozen once the work order is released.");
  if (line.remove && line.id) { await tx.orderBomLine.delete({ where: { id: line.id } }); return; }
  const it = await tx.item.findFirst({ where: { id: line.itemId, companyId: ctx.companyId }, include: { uom: true } });
  if (!it) throw new BusinessError("Item not found.");
  if (D(line.requiredQty).lte(0)) throw new BusinessError("Quantity must be more than zero.");
  const data = { itemId: it.id, description: it.name, uomCode: it.uom.code, requiredQty: D(line.requiredQty).toFixed(3), qtyPer: D(line.requiredQty).div(wo.qty.toString()).toFixed(3), stdRate: it.standardCost, stage: line.stage || null };
  if (line.id) await tx.orderBomLine.update({ where: { id: line.id }, data });
  else await tx.orderBomLine.create({ data: { ...data, workOrderId: wo.id, lineNo: (wo.bom.reduce((m, l) => Math.max(m, l.lineNo), 0) || 0) + 1 } });
}

export async function woTransition(ctx: ServiceCtx, woId: string, to: "RELEASED" | "CLOSED" | "CANCELLED", reason: string | undefined, tx: Tx) {
  const wo = await tx.workOrder.findFirst({ where: { id: woId, companyId: ctx.companyId }, include: { bom: true, jobCards: true } });
  if (!wo) throw new BusinessError("Work order not found.");
  try { woAssertMove(wo.status, to); } catch (e) { throw new BusinessError((e as Error).message); }
  const data: Record<string, unknown> = { status: to };
  if (to === "RELEASED") {
    if (!wo.bom.length) throw new BusinessError("Add the BOM before releasing.");
    const year = new Date(`${todayIst()}T00:00:00Z`).getUTCFullYear();
    const seq = Number(wo.docNo.match(/(\d+)$/)?.[1] ?? 1);
    data.serialNos = serialNumbers("SPF", seq, Number(wo.qty), year);
    data.releasedAt = new Date();
    await notifyRole(tx, ctx.companyId, "stores", { title: `${wo.docNo} released: issue materials`, body: `${wo.description} × ${D(wo.qty).toString()} — ${wo.bom.length} components.`, href: `/make/work-orders/${wo.id}`, entity: "WorkOrder", entityId: wo.id });
  }
  if (to === "CANCELLED") {
    if (!reason?.trim()) throw new BusinessError("A reason is required to cancel.");
    if (wo.bom.some((l) => D(l.issuedQty).gt(0))) throw new BusinessError("Materials are issued to this work order. Return them to stores first.");
    data.cancelledReason = reason;
  }
  if (to === "CLOSED") data.closedAt = new Date();
  await tx.workOrder.update({ where: { id: wo.id }, data });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: to === "CANCELLED" ? "cancel" : "status", entity: "WorkOrder", entityId: wo.id, label: `WO ${wo.docNo}`, before: { status: wo.status }, after: { status: to, ...(reason ? { reason } : {}) } }, tx);
}

/** Issue the open balance of the order BOM (or a selection) from stores as one material issue. */
export async function issueMaterials(ctx: ServiceCtx, woId: string, sel: { lineId: string; qty: string }[] | null, kind: "ISSUE" | "RETURN", tx: Tx) {
  const wo = await tx.workOrder.findFirst({ where: { id: woId, companyId: ctx.companyId }, include: { bom: { orderBy: { lineNo: "asc" } } } });
  if (!wo) throw new BusinessError("Work order not found.");
  if (!["RELEASED", "IN_PROGRESS"].includes(wo.status)) throw new BusinessError(kind === "ISSUE" ? "Release the work order before issuing materials." : "Materials can be returned only while the work order is open.");
  if (!wo.storeLocationId) throw new BusinessError("Set the stores location on the work order.");
  const items = await tx.item.findMany({ where: { id: { in: wo.bom.map((l) => l.itemId) } }, select: { id: true, type: true } });
  const pick = sel ?? (kind === "ISSUE" ? wo.bom.filter((l) => isStocked(items.find((i) => i.id === l.itemId)?.type ?? "")).map((l) => ({ lineId: l.id, qty: Decimal.max(0, D(l.requiredQty).sub(l.issuedQty.toString())).toString() })) : []);
  const lines = pick.filter((p) => D(p.qty).gt(0)).map((p) => {
    const l = wo.bom.find((b) => b.id === p.lineId);
    if (!l) throw new BusinessError("A line is not on this work order.");
    if (kind === "RETURN" && D(p.qty).gt(l.issuedQty.toString())) throw new BusinessError(`${l.description}: only ${D(l.issuedQty).toString()} was issued.`);
    return { itemId: l.itemId, qty: D(p.qty).toString(), orderBomLineId: l.id };
  });
  if (!lines.length) throw new BusinessError(kind === "ISSUE" ? "Everything on the BOM is already issued." : "Enter the quantities to return.");
  const doc = await saveStockDoc(ctx, { docType: kind, docDate: todayIst(), fromLocationId: kind === "ISSUE" ? wo.storeLocationId : null, toLocationId: kind === "RETURN" ? wo.storeLocationId : null, workOrderId: wo.id, purpose: `${wo.docNo} · ${wo.description}`, lines }, tx);
  await postStockDoc(ctx, doc.id, tx);
  if (kind === "ISSUE" && wo.status === "RELEASED") await tx.workOrder.update({ where: { id: wo.id }, data: { status: "IN_PROGRESS", startedAt: new Date() } });
  return doc;
}

// ── Job cards (incl. outsourced job work) ────────────────────

export type JobCardUpdate = { status?: "PENDING" | "IN_PROGRESS" | "DONE" | "SKIPPED"; operatorName?: string | null; actualHours?: string | null; outsourced?: boolean; vendorId?: string | null; challanNo?: string | null; sentOn?: string | null; receivedOn?: string | null; jobWorkCost?: string | null; remarks?: string | null };

export async function updateJobCard(ctx: ServiceCtx, cardId: string, u: JobCardUpdate, tx: Tx) {
  const card = await tx.productionJobCard.findFirst({ where: { id: cardId, companyId: ctx.companyId }, include: { workOrder: true } });
  if (!card) throw new BusinessError("Job card not found.");
  const wo = card.workOrder;
  if (!["RELEASED", "IN_PROGRESS"].includes(wo.status)) throw new BusinessError(`The work order is ${WO_STATUS_LABEL[wo.status]?.toLowerCase()}; job cards cannot change.`);
  const data: Record<string, unknown> = {};
  if (u.operatorName !== undefined) data.operatorName = emptyToNull(u.operatorName);
  if (u.actualHours != null && u.actualHours !== "") { if (D(u.actualHours).lt(0)) throw new BusinessError("Hours cannot be negative."); data.actualHours = D(u.actualHours).toFixed(2); }
  if (u.remarks !== undefined) data.remarks = emptyToNull(u.remarks);
  if (u.outsourced !== undefined) data.outsourced = u.outsourced;
  const outsourced = u.outsourced ?? card.outsourced;
  if (outsourced) {
    if (u.vendorId !== undefined) {
      const v = u.vendorId ? await tx.vendor.findFirst({ where: { id: u.vendorId, companyId: ctx.companyId } }) : null;
      data.vendorId = v?.id ?? null; data.vendorName = v?.name ?? null;
    }
    if (u.challanNo !== undefined) data.challanNo = emptyToNull(u.challanNo);
    if (u.sentOn !== undefined) data.sentOn = toDate(u.sentOn);
    if (u.receivedOn !== undefined) data.receivedOn = toDate(u.receivedOn);
    if (u.jobWorkCost != null && u.jobWorkCost !== "") data.jobWorkCost = D(u.jobWorkCost).toFixed(2);
  }
  if (u.status && u.status !== card.status) {
    if (u.status === "IN_PROGRESS") data.startedAt = card.startedAt ?? new Date();
    if (u.status === "DONE") {
      const hours = data.actualHours ?? card.actualHours.toString();
      if (!outsourced && D(hours as string).lte(0)) throw new BusinessError("Enter the actual hours before marking the stage done.", { fieldErrors: { actualHours: "Required" } });
      if (outsourced && !(data.vendorId ?? card.vendorId)) throw new BusinessError("Pick the job-work vendor.", { fieldErrors: { vendorId: "Required" } });
      if (outsourced && !(data.receivedOn ?? card.receivedOn)) data.receivedOn = toDate(todayIst());
      data.completedAt = new Date();
    }
    data.status = u.status;
  }
  await tx.productionJobCard.update({ where: { id: card.id }, data });
  // outsourced: send material out on a returnable gate pass when sent to the vendor
  if (outsourced && u.sentOn && !card.sentOn && (data.vendorName ?? card.vendorName)) {
    const gp = await saveStockDoc(ctx, { docType: "GATEPASS", docDate: u.sentOn, workOrderId: wo.id, vendorId: (data.vendorId as string) ?? card.vendorId, partyName: (data.vendorName as string) ?? card.vendorName, returnable: true, expectedReturn: addDays(u.sentOn, 7), purpose: `Job work: ${STAGE_LABEL[card.stage] ?? card.stage} for ${wo.docNo}`, lines: [{ itemId: wo.itemId, qty: "1", note: "Assembly sent for job work" }] }, tx);
    await tx.stockDoc.update({ where: { id: gp.id }, data: { status: "POSTED", postedAt: new Date(), postedByName: ctx.user?.name } });
  }
  const cards = await tx.productionJobCard.findMany({ where: { workOrderId: wo.id } });
  const progressPct = workOrderProgress(cards.map((c) => ({ status: c.status, plannedHours: c.plannedHours.toString() })));
  await tx.workOrder.update({ where: { id: wo.id }, data: { progressPct, ...(wo.status === "RELEASED" && cards.some((c) => c.status !== "PENDING") ? { status: "IN_PROGRESS", startedAt: new Date() } : {}) } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "WorkOrder", entityId: wo.id, label: `${card.docNo} · ${STAGE_LABEL[card.stage] ?? card.stage}`, before: { status: card.status, hours: card.actualHours.toString() }, after: { status: (data.status as string) ?? card.status, hours: (data.actualHours as string) ?? card.actualHours.toString() } }, tx);
  if (card.stage === "TESTING" && u.status === "DONE") await notifyRole(tx, ctx.companyId, "qc", { title: `${wo.docNo} ready for final inspection`, body: `${wo.description} — record the final QC and test certificate.`, href: `/make/work-orders/${wo.id}`, entity: "WorkOrder", entityId: wo.id });
  return { progressPct };
}

// ── QC inspections & test certificates ───────────────────────

export type QcInput = { id?: string; kind: "INCOMING" | "IN_PROCESS" | "FINAL"; workOrderId?: string | null; jobCardId?: string | null; itemName?: string | null; qtyInspected?: string | null; qtyAccepted?: string | null; qtyRejected?: string | null; result?: "PASS" | "FAIL" | "CONDITIONAL" | null; checks?: { param: string; spec: string; observed: string; ok: boolean }[]; remarks?: string | null; complete?: boolean };

export async function saveQcInspection(ctx: ServiceCtx, input: QcInput, tx: Tx) {
  let qc = input.id ? await tx.qcInspection.findFirst({ where: { id: input.id, companyId: ctx.companyId } }) : null;
  if (input.id && !qc) throw new BusinessError("Inspection not found.");
  if (qc?.status === "DONE") throw new BusinessError("This inspection is already recorded.");
  if (!qc) {
    const wo = input.workOrderId ? await tx.workOrder.findFirst({ where: { id: input.workOrderId, companyId: ctx.companyId } }) : null;
    if (input.kind !== "INCOMING" && !wo) throw new BusinessError("Pick the work order.");
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "QC", fyId: ctx.fyId }, tx);
    qc = await tx.qcInspection.create({ data: { companyId: ctx.companyId, fyId: ctx.fyId, createdById: ctx.user?.id, docNo, kind: input.kind, workOrderId: wo?.id ?? null, jobCardId: input.jobCardId || null, itemId: wo?.itemId ?? null, itemName: input.itemName || wo?.description || "—", refNo: wo?.docNo ?? null, qtyInspected: input.qtyInspected || wo?.qty.toString() || "1", checks: input.checks ?? QC_TEMPLATES[input.kind]!.map((c) => ({ ...c, observed: "", ok: true })) } });
  }
  const inspected = D(input.qtyInspected ?? qc.qtyInspected.toString());
  const rejected = D(input.qtyRejected || 0);
  const accepted = input.qtyAccepted ? D(input.qtyAccepted) : inspected.sub(rejected);
  if (accepted.add(rejected).gt(inspected)) throw new BusinessError("Accepted + rejected cannot exceed the quantity inspected.");
  const data: Record<string, unknown> = { qtyInspected: inspected.toFixed(3), qtyAccepted: accepted.toFixed(3), qtyRejected: rejected.toFixed(3), remarks: emptyToNull(input.remarks), ...(input.checks ? { checks: input.checks } : {}) };
  if (input.complete) {
    const checks = input.checks ?? (qc.checks as { ok: boolean }[] | null) ?? [];
    const result = input.result ?? (checks.some((c) => !c.ok) || rejected.gt(0) ? (accepted.gt(0) ? "CONDITIONAL" : "FAIL") : "PASS");
    if (result === "CONDITIONAL" && !input.remarks?.trim()) throw new BusinessError("Describe the deviation accepted.", { fieldErrors: { remarks: "Required for a conditional pass" } });
    Object.assign(data, { status: "DONE", result, inspectorName: ctx.user?.name, inspectedAt: new Date() });
  }
  const after = await tx.qcInspection.update({ where: { id: qc.id }, data });
  if (input.complete) {
    if (after.kind === "INCOMING") await applyIncomingQc(tx, ctx, after.id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "QcInspection", entityId: after.id, label: `${after.docNo} · ${after.itemName}`, after: { result: after.result, accepted: after.qtyAccepted.toString(), rejected: after.qtyRejected.toString() } }, tx);
    if (after.result === "FAIL" && after.workOrderId) await notifyRole(tx, ctx.companyId, "production", { title: `${after.refNo}: ${after.kind === "FINAL" ? "final" : "in-process"} inspection failed`, body: after.remarks ?? after.itemName, href: `/make/work-orders/${after.workOrderId}`, kind: "overdue", entity: "WorkOrder", entityId: after.workOrderId });
  }
  return after;
}

export type TestCertInput = { id?: string; workOrderId: string; serialNo: string; testDate: string; flowRateLph?: string | null; vacuumMbar?: string | null; heaterKw?: string | null; oilTempC?: string | null; bdvBeforeKv?: string | null; bdvAfterKv?: string | null; moistureBeforePpm?: string | null; moistureAfterPpm?: string | null; tests?: { name: string; spec: string; observed: string; ok: boolean }[]; remarks?: string | null; witnessedBy?: string | null };

const num = (s: string | null | undefined) => (s == null || s === "" ? null : Number(s));

export async function saveTestCertificate(ctx: ServiceCtx, input: TestCertInput, tx: Tx) {
  const wo = await tx.workOrder.findFirst({ where: { id: input.workOrderId, companyId: ctx.companyId } });
  if (!wo) throw new BusinessError("Work order not found.");
  if (!wo.serialNos.includes(input.serialNo)) throw new BusinessError("Pick a serial number of this work order.", { fieldErrors: { serialNo: "Not on this work order" } });
  const item = await tx.item.findUniqueOrThrow({ where: { id: wo.itemId } });
  const values = {
    testDate: toDate(input.testDate)!, serialNo: input.serialNo, flowRateLph: emptyToNull(input.flowRateLph), vacuumMbar: emptyToNull(input.vacuumMbar), heaterKw: emptyToNull(input.heaterKw), oilTempC: emptyToNull(input.oilTempC),
    bdvBeforeKv: emptyToNull(input.bdvBeforeKv), bdvAfterKv: emptyToNull(input.bdvAfterKv), moistureBeforePpm: emptyToNull(input.moistureBeforePpm), moistureAfterPpm: emptyToNull(input.moistureAfterPpm),
    tests: input.tests ?? [], remarks: emptyToNull(input.remarks), witnessedBy: emptyToNull(input.witnessedBy), testedByName: ctx.user?.name ?? null,
  };
  const { result } = testCertResult({ capacityLph: item.capacityLph, flowRateLph: num(input.flowRateLph), vacuumMbar: num(input.vacuumMbar), bdvAfterKv: num(input.bdvAfterKv), moistureAfterPpm: num(input.moistureAfterPpm), tests: input.tests });
  if (input.id) {
    const tc = await tx.testCertificate.findFirst({ where: { id: input.id, companyId: ctx.companyId } });
    if (!tc) throw new BusinessError("Test certificate not found.");
    if (tc.status !== "DRAFT") throw new BusinessError("An issued certificate cannot be changed. Cancel it and record a new test.");
    return tx.testCertificate.update({ where: { id: tc.id }, data: { ...values, result } });
  }
  const dup = await tx.testCertificate.findFirst({ where: { companyId: ctx.companyId, serialNo: input.serialNo, status: { not: "CANCELLED" } } });
  if (dup) throw new BusinessError(`${input.serialNo} already has certificate ${dup.docNo}.`);
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "TC", fyId: ctx.fyId }, tx);
  const tc = await tx.testCertificate.create({ data: { ...values, result, companyId: ctx.companyId, fyId: ctx.fyId, createdById: ctx.user?.id, docNo, workOrderId: wo.id, itemId: item.id, modelName: item.name, capacityLph: item.capacityLph, customerName: wo.customerName, soNo: wo.soNo } });
  await linkDocs(tx, ctx.companyId, { type: "WO", id: wo.id, no: wo.docNo }, { type: "TC", id: tc.id, no: tc.docNo });
  return tc;
}

export async function issueTestCertificate(ctx: ServiceCtx, id: string, tx: Tx) {
  const tc = await tx.testCertificate.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!tc) throw new BusinessError("Test certificate not found.");
  if (tc.status !== "DRAFT") throw new BusinessError("Already issued.");
  const { result, reasons } = testCertResult({ capacityLph: tc.capacityLph, flowRateLph: num(tc.flowRateLph?.toString()), vacuumMbar: num(tc.vacuumMbar?.toString()), bdvAfterKv: num(tc.bdvAfterKv?.toString()), moistureAfterPpm: num(tc.moistureAfterPpm?.toString()), tests: (tc.tests as { ok: boolean }[] | null) ?? [] });
  if (result === "FAIL") throw new BusinessError(`The machine has not passed: ${reasons.join(" ")}`);
  if (tc.bdvAfterKv == null || tc.moistureAfterPpm == null || tc.vacuumMbar == null) throw new BusinessError("Record BDV, moisture and vacuum before issuing.");
  await tx.testCertificate.update({ where: { id: tc.id }, data: { status: "ISSUED", result, issuedAt: new Date(), issuedByName: ctx.user?.name } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "TestCertificate", entityId: tc.id, label: `${tc.docNo} · ${tc.serialNo}`, before: { status: "DRAFT" }, after: { status: "ISSUED", result } }, tx);
}

export async function cancelTestCertificate(ctx: ServiceCtx, id: string, reason: string, tx: Tx) {
  if (!reason.trim()) throw new BusinessError("A reason is required to cancel.");
  const tc = await tx.testCertificate.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!tc) throw new BusinessError("Test certificate not found.");
  const wo = await tx.workOrder.findUniqueOrThrow({ where: { id: tc.workOrderId } });
  if (["COMPLETED", "CLOSED"].includes(wo.status)) throw new BusinessError("The machine is already in finished goods; the certificate stays.");
  await tx.testCertificate.update({ where: { id: tc.id }, data: { status: "CANCELLED", cancelledReason: reason } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "TestCertificate", entityId: tc.id, label: tc.docNo, after: { reason } }, tx);
}

// ── Costing & completion ─────────────────────────────────────

export async function workOrderCost(tx: Tx, woId: string) {
  const wo = await tx.workOrder.findUniqueOrThrow({ where: { id: woId }, include: { bom: true, jobCards: true } });
  const moves = await tx.stockLedger.aggregate({ where: { workOrderId: wo.id, refType: { in: ["ISSUE", "RETURN"] } }, _sum: { value: true } });
  const reversals = await tx.stockLedger.aggregate({ where: { workOrderId: wo.id, refType: "REVERSAL" }, _sum: { value: true } });
  const issuedValue = D(moves._sum.value).add(D(reversals._sum.value)).neg();
  let saleValue: string | null = null;
  if (wo.soLineId) {
    const l = await tx.salesDocLine.findUnique({ where: { id: wo.soLineId } });
    if (l) saleValue = D(l.taxableAmount).div(l.qty.toString()).mul(wo.qty.toString()).toFixed(2);
  }
  const plannedHours = wo.jobCards.filter((c) => !c.outsourced).reduce((s, c) => s.add(c.plannedHours.toString()), new Decimal(0));
  const actualHours = wo.jobCards.reduce((s, c) => s.add(c.actualHours.toString()), new Decimal(0));
  const actualJobWork = wo.jobCards.reduce((s, c) => s.add(c.jobWorkCost.toString()), new Decimal(0));
  const plannedJobWork = wo.jobCards.filter((c) => c.outsourced).reduce((s, c) => s.add(D(c.plannedHours).mul(wo.labourRate.toString())), new Decimal(0));
  return jobCost({ bom: wo.bom.map((l) => ({ requiredQty: l.requiredQty.toString(), stdRate: l.stdRate.toString() })), plannedHours, actualHours, labourRate: wo.labourRate.toString(), overheadPct: wo.overheadPct.toString(), issuedValue, plannedJobWork, actualJobWork, saleValue });
}

/** Complete: every unit needs an issued, passing test certificate; finished machines go into FG at actual cost. */
export async function completeWorkOrder(ctx: ServiceCtx, woId: string, tx: Tx) {
  const wo = await tx.workOrder.findFirst({ where: { id: woId, companyId: ctx.companyId }, include: { jobCards: true } });
  if (!wo) throw new BusinessError("Work order not found.");
  try { woAssertMove(wo.status, "COMPLETED"); } catch (e) { throw new BusinessError((e as Error).message); }
  const open = wo.jobCards.filter((c) => !["DONE", "SKIPPED"].includes(c.status));
  if (open.length) throw new BusinessError(`Finish the open stages first: ${open.map((c) => STAGE_LABEL[c.stage] ?? c.stage).join(", ")}.`);
  const certs = await tx.testCertificate.findMany({ where: { workOrderId: wo.id, status: "ISSUED", result: "PASS" } });
  const missing = wo.serialNos.filter((s) => !certs.some((c) => c.serialNo === s));
  if (missing.length) throw new BusinessError(`Issue a passing test certificate for ${missing.join(", ")} before completing.`);
  const finalQc = await tx.qcInspection.findFirst({ where: { workOrderId: wo.id, kind: "FINAL", status: "DONE", result: { in: ["PASS", "CONDITIONAL"] } } });
  if (!finalQc) throw new BusinessError("Record the final QC inspection before completing.");
  if (!wo.fgLocationId) throw new BusinessError("Set the finished-goods location on the work order.");
  const cost = await workOrderCost(tx, wo.id);
  const unitRate = D(cost.actual.total).div(wo.qty.toString());
  for (const serial of wo.serialNos) {
    await moveStock(tx, ctx, { itemId: wo.itemId, locationId: wo.fgLocationId, qty: 1, rate: unitRate.toFixed(4), refType: "WO_RECEIPT", refId: wo.id, refNo: wo.docNo, workOrderId: wo.id, serialNo: serial, note: wo.customerName ? `For ${wo.customerName}` : null });
  }
  await tx.workOrder.update({ where: { id: wo.id }, data: { status: "COMPLETED", completedAt: new Date(), progressPct: 100 } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "WorkOrder", entityId: wo.id, label: `WO ${wo.docNo}`, before: { status: wo.status }, after: { status: "COMPLETED", serials: wo.serialNos.join(", ") } }, tx);
  await notifyRole(tx, ctx.companyId, ["sales", "accounts"], { title: `${wo.description} ready to dispatch`, body: `${wo.docNo}${wo.soNo ? ` for ${wo.soNo}` : ""}${wo.customerName ? ` · ${wo.customerName}` : ""} — ${wo.serialNos.join(", ")}`, href: wo.soId ? `/sell/sales-orders/${wo.soId}` : `/make/work-orders/${wo.id}`, kind: "success", entity: "WorkOrder", entityId: wo.id });
}

// ── MRP ──────────────────────────────────────────────────────

/** Net requirements across released / in-progress / draft work orders, plus items below reorder level. */
export async function runMrp(companyId: string, tx: Tx = prisma) {
  const wos = await tx.workOrder.findMany({ where: { companyId, status: { in: ["DRAFT", "RELEASED", "IN_PROGRESS"] } }, include: { bom: true } });
  const demand = wos.flatMap((w) => w.bom.map((l) => ({ itemId: l.itemId, qty: Decimal.max(0, D(l.requiredQty).sub(l.issuedQty.toString())), workOrderId: w.id, workOrderNo: w.docNo })));
  const reorderItems = await tx.item.findMany({ where: { companyId, isActive: true, reorderLevel: { gt: 0 } }, select: { id: true } });
  const ids = [...new Set([...demand.map((d) => d.itemId), ...reorderItems.map((r) => r.id)])];
  const [items, balances, poLines, indLines] = await Promise.all([
    tx.item.findMany({ where: { id: { in: ids } }, include: { uom: true, taxRate: true } }),
    tx.stockBalance.groupBy({ by: ["itemId"], where: { itemId: { in: ids }, location: { kind: { in: ["STORE", "WIP"] } } }, _sum: { qty: true } }),
    tx.purchaseDocLine.findMany({ where: { itemId: { in: ids }, doc: { companyId, docType: "PO", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] } } } }),
    tx.purchaseDocLine.findMany({ where: { itemId: { in: ids }, doc: { companyId, docType: { in: ["IND", "RFQ"] }, status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT", "PARTIALLY_CONVERTED"] } } }, include: { doc: { select: { docType: true } } } }),
  ]);
  // open PO = ordered − received (accepted); open indent = indented − ordered
  const received = await tx.purchaseDocLine.findMany({ where: { sourceLineId: { in: [...poLines, ...indLines].map((l) => l.id) }, doc: { status: { notIn: ["CANCELLED"] } } }, include: { doc: { select: { docType: true, status: true } } } });
  const supply = new Map<string, Supply>();
  for (const id of ids) {
    const onHand = D(balances.find((b) => b.itemId === id)?._sum.qty);
    const onOrder = poLines.filter((l) => l.itemId === id).reduce((s, l) => s.add(Decimal.max(0, D(l.qty).sub(received.filter((r) => r.sourceLineId === l.id && r.doc.docType === "GRN" && r.doc.status === "APPROVED").reduce((a, r) => a.add((r.acceptedQty ?? r.qty).toString()), new Decimal(0))))), new Decimal(0));
    const indented = indLines.filter((l) => l.itemId === id && l.doc.docType === "IND").reduce((s, l) => s.add(Decimal.max(0, D(l.qty).sub(received.filter((r) => r.sourceLineId === l.id && r.doc.docType === "PO").reduce((a, r) => a.add(r.qty.toString()), new Decimal(0))))), new Decimal(0));
    const it = items.find((x) => x.id === id);
    supply.set(id, { onHand, onOrder, indented, reorderLevel: it?.reorderLevel?.toString() ?? null });
  }
  const shortages = netRequirements(demand.filter((d) => isStocked(items.find((i) => i.id === d.itemId)?.type ?? "")), supply, reorderItems.map((r) => r.id));
  return shortages.map((s) => {
    const it = items.find((i) => i.id === s.itemId)!;
    return { ...s, code: it.code, name: it.name, uomCode: it.uom.code, hsnSac: it.hsnSac, taxRatePct: it.taxRate.ratePct.toString(), lastPurchaseRate: it.lastPurchaseRate?.toString() ?? null };
  });
}

/** Raise one indent for the chosen MRP suggestions. */
export async function indentFromMrp(ctx: ServiceCtx, picks: { itemId: string; qty: string; workOrderId?: string | null }[], tx: Tx) {
  if (!picks.length) throw new BusinessError("Pick at least one item to indent.");
  const items = await tx.item.findMany({ where: { id: { in: picks.map((p) => p.itemId) }, companyId: ctx.companyId }, include: { uom: true, taxRate: true } });
  const store = await defaultLocation(tx, ctx.companyId, "STORE");
  const ind = await savePurchaseDoc(ctx, {
    docType: "IND", docDate: todayIst(), requiredBy: addDays(todayIst(), 14), locationId: store?.id ?? null, source: "MRP", rfqVendorIds: [], notes: "Raised from the MRP run",
    lines: picks.map((p) => {
      const it = items.find((i) => i.id === p.itemId);
      if (!it) throw new BusinessError("Item not found.");
      return { itemId: it.id, description: it.name, hsnSac: it.hsnSac, uomCode: it.uom.code, qty: D(p.qty).toString(), rate: "0", taxRatePct: it.taxRate.ratePct.toString(), workOrderId: p.workOrderId || null };
    }),
  }, tx);
  await notifyRole(tx, ctx.companyId, "purchase", { title: `Indent ${ind.docNo} from MRP`, body: `${picks.length} item(s) short for production.`, href: `/buy/indents/${ind.id}`, entity: "PurchaseDoc", entityId: ind.id });
  return ind;
}
