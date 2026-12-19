import "server-only";
import Decimal from "decimal.js";
import { prisma } from "../db";
import type { CurrentUser } from "../session";
import { getChain } from "../services/chain";
import { runMrp, whereUsed, workOrderCost } from "../services/make";
import { loadExtras } from "./record";
import { can, isFieldHidden } from "@/lib/permissions";
import { STAGE_LABEL } from "@/lib/make";

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const s = (v: { toString(): string } | null | undefined) => (v == null ? "" : v.toString());

// ── BOMs ───────────────────────────────────────────────────────

export async function loadBoms(user: CurrentUser, selectedId?: string, usedItemId?: string) {
  const hideCost = isFieldHidden(user.permissions, "Item", "standardCost");
  const [boms, items] = await Promise.all([
    prisma.bomTemplate.findMany({ where: { companyId: user.companyId }, orderBy: { name: "asc" }, include: { item: { select: { code: true, name: true, type: true } }, lines: { orderBy: { lineNo: "asc" }, include: { item: { include: { uom: true } } } }, changes: { orderBy: { version: "desc" } } } }),
    prisma.item.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: { code: "asc" }, include: { uom: true } }),
  ]);
  const sel = boms.find((b) => b.id === selectedId);
  const [used, selUsed] = await Promise.all([
    usedItemId ? whereUsed(user.companyId, usedItemId) : null,
    sel ? whereUsed(user.companyId, sel.itemId) : null,
  ]);
  const withBom = new Set(boms.map((b) => b.itemId));
  return {
    hideCost,
    boms: boms.map((b) => {
      const std = b.lines.reduce((t, l) => t.add(new Decimal(l.qty.toString()).mul(l.item.standardCost.toString())), new Decimal(0));
      return {
        id: b.id, itemId: b.itemId, itemCode: b.item.code, itemName: b.item.name, name: b.name, version: b.version, labourHours: s(b.labourHours), notes: b.notes ?? "", isActive: b.isActive,
        isSubAssembly: b.item.type !== "FINISHED", lineCount: b.lines.length, updatedAt: b.updatedAt.toISOString(), materialCost: hideCost ? null : std.toFixed(2),
        lines: b.lines.map((l) => ({ id: l.id, itemId: l.itemId, code: l.item.code, name: l.item.name, uomCode: l.item.uom.code, qty: s(l.qty), stage: l.stage ?? "", altItemIds: l.altItemIds, note: l.note ?? "", hasBom: withBom.has(l.itemId), stdRate: hideCost ? null : l.item.standardCost.toString() })),
        changes: b.changes.map((c) => ({ id: c.id, ecnNo: c.ecnNo, version: c.version, reason: c.reason, at: c.createdAt.toISOString(), by: c.userName ?? "", changes: (c.changes as { kind: string; item: string; from?: string; to?: string }[]) ?? [] })),
      };
    }),
    items: items.map((i) => ({ id: i.id, code: i.code, name: i.name, type: i.type, uomCode: i.uom.code, isConfigurable: i.isConfigurable })),
    selectedUsedIn: selUsed,
    used: used && usedItemId ? { itemId: usedItemId, ...used } : null,
  };
}
export type BomData = Awaited<ReturnType<typeof loadBoms>>;

// ── Work orders ────────────────────────────────────────────────

export async function loadWorkOrders(user: CurrentUser) {
  const [wos, sos, items, locations] = await Promise.all([
    prisma.workOrder.findMany({ where: { companyId: user.companyId }, orderBy: [{ docDate: "desc" }, { docNo: "desc" }], take: 1000 }),
    prisma.salesDoc.findMany({ where: { companyId: user.companyId, docType: "SO", kind: "MACHINE", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] } }, select: { id: true, docNo: true, customerName: true, deliveryDate: true }, orderBy: { docDate: "desc" } }),
    prisma.item.findMany({ where: { companyId: user.companyId, isActive: true, OR: [{ type: "FINISHED" }, { boms: { some: {} } }] }, select: { id: true, code: true, name: true, type: true }, orderBy: { code: "asc" } }),
    prisma.location.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, code: true, name: true, kind: true }, orderBy: { code: "asc" } }),
  ]);
  const covered = new Set(wos.filter((w) => w.status !== "CANCELLED" && w.soId).map((w) => w.soId));
  const today = iso(new Date());
  return {
    rows: wos.map((w) => ({
      id: w.id, docNo: w.docNo, docDate: iso(w.docDate), status: w.status, description: w.description, qty: s(w.qty), soNo: w.soNo ?? "", soId: w.soId, customerName: w.customerName ?? "",
      dueDate: iso(w.dueDate), priority: w.priority, progressPct: w.progressPct, serials: w.serialNos.join(", "),
      late: !!w.dueDate && iso(w.dueDate) < today && ["DRAFT", "RELEASED", "IN_PROGRESS"].includes(w.status),
    })),
    salesOrders: sos.map((so) => ({ id: so.id, label: `${so.docNo} · ${so.customerName}`, covered: covered.has(so.id), deliveryDate: iso(so.deliveryDate) })),
    items: items.map((i) => ({ id: i.id, label: `${i.code} · ${i.name}`, type: i.type })),
    locations: locations.map((l) => ({ id: l.id, label: `${l.name} (${l.code})`, kind: l.kind })),
  };
}
export type WorkOrderListData = Awaited<ReturnType<typeof loadWorkOrders>>;

export async function loadWorkOrder(user: CurrentUser, id: string) {
  const wo = await prisma.workOrder.findFirst({ where: { id, companyId: user.companyId }, include: { bom: { orderBy: { lineNo: "asc" } }, jobCards: { orderBy: { seq: "asc" } } } });
  if (!wo) return null;
  const hideCost = isFieldHidden(user.permissions, "WorkOrder", "cost");
  const itemIds = [...new Set(wo.bom.map((l) => l.itemId))];
  const [chain, items, balances, qc, certs, stockDocs, vendors, locations, extras, product] = await Promise.all([
    getChain(wo.id, "WO"),
    prisma.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, code: true, type: true } }),
    wo.storeLocationId ? prisma.stockBalance.findMany({ where: { itemId: { in: itemIds }, locationId: wo.storeLocationId } }) : [],
    prisma.qcInspection.findMany({ where: { companyId: user.companyId, workOrderId: wo.id }, orderBy: { createdAt: "asc" } }),
    prisma.testCertificate.findMany({ where: { companyId: user.companyId, workOrderId: wo.id }, orderBy: { docNo: "asc" } }),
    prisma.stockDoc.findMany({ where: { companyId: user.companyId, workOrderId: wo.id }, orderBy: { createdAt: "desc" }, include: { _count: { select: { lines: true } } } }),
    prisma.vendor.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.location.findMany({ where: { id: { in: [wo.storeLocationId, wo.fgLocationId].filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    loadExtras(user.companyId, "WorkOrder", [wo.id], 300, user.permissions),
    prisma.item.findUnique({ where: { id: wo.itemId }, select: { code: true, capacityLph: true } }),
  ]);
  const cost = hideCost ? null : await workOrderCost(prisma, wo.id);
  const p = user.permissions;
  return {
    wo: {
      id: wo.id, docNo: wo.docNo, docDate: iso(wo.docDate), status: wo.status, description: wo.description, itemId: wo.itemId, itemCode: product?.code ?? "", capacityLph: product?.capacityLph ?? null, qty: s(wo.qty),
      soId: wo.soId, soNo: wo.soNo ?? "", customerName: wo.customerName ?? "", dueDate: iso(wo.dueDate), priority: wo.priority, progressPct: wo.progressPct, serialNos: wo.serialNos,
      storeLocationId: wo.storeLocationId, fgLocationId: wo.fgLocationId, storeName: locations.find((l) => l.id === wo.storeLocationId)?.name ?? "", fgName: locations.find((l) => l.id === wo.fgLocationId)?.name ?? "",
      labourRate: hideCost ? null : s(wo.labourRate), overheadPct: hideCost ? null : s(wo.overheadPct), notes: wo.notes ?? "", cancelledReason: wo.cancelledReason ?? "",
      releasedAt: wo.releasedAt?.toISOString() ?? "", startedAt: wo.startedAt?.toISOString() ?? "", completedAt: wo.completedAt?.toISOString() ?? "",
    },
    bom: wo.bom.map((l) => {
      const it = items.find((x) => x.id === l.itemId);
      const onHand = balances.find((b) => b.itemId === l.itemId)?.qty.toString() ?? "0";
      const open = Decimal.max(0, new Decimal(l.requiredQty.toString()).sub(l.issuedQty.toString()));
      return {
        id: l.id, itemId: l.itemId, code: it?.code ?? "", type: it?.type ?? "", description: l.description, uomCode: l.uomCode, qtyPer: s(l.qtyPer), requiredQty: s(l.requiredQty), issuedQty: s(l.issuedQty),
        open: open.toString(), onHand, short: open.gt(onHand), path: l.path ?? "", stage: l.stage ?? "", stdRate: hideCost ? null : s(l.stdRate),
      };
    }),
    jobCards: wo.jobCards.map((c) => ({
      id: c.id, docNo: c.docNo, seq: c.seq, stage: c.stage, stageLabel: STAGE_LABEL[c.stage] ?? c.stage, status: c.status, operatorName: c.operatorName ?? "", plannedHours: s(c.plannedHours), actualHours: s(c.actualHours),
      outsourced: c.outsourced, vendorId: c.vendorId, vendorName: c.vendorName ?? "", challanNo: c.challanNo ?? "", sentOn: iso(c.sentOn), receivedOn: iso(c.receivedOn), jobWorkCost: hideCost ? null : s(c.jobWorkCost), remarks: c.remarks ?? "",
    })),
    qc: qc.map((q) => ({ id: q.id, docNo: q.docNo, kind: q.kind, status: q.status, result: q.result ?? "", jobCardId: q.jobCardId, inspector: q.inspectorName ?? "", at: q.inspectedAt?.toISOString() ?? "", remarks: q.remarks ?? "" })),
    certs: certs.map((c) => ({ id: c.id, docNo: c.docNo, serialNo: c.serialNo, status: c.status, result: c.result ?? "", testDate: iso(c.testDate), bdvAfterKv: s(c.bdvAfterKv), moistureAfterPpm: s(c.moistureAfterPpm) })),
    stockDocs: stockDocs.map((d) => ({ id: d.id, docNo: d.docNo, docType: d.docType, docDate: iso(d.docDate), status: d.status, lines: d._count.lines, partyName: d.partyName ?? "", returnable: d.returnable })),
    cost,
    vendors,
    chain,
    extras,
    perms: {
      edit: can(p, "make.work-order", "edit"), create: can(p, "make.work-order", "create"), cancel: can(p, "make.work-order", "cancel"), approve: can(p, "make.work-order", "approve"),
      issue: can(p, "buy.stock", "create"), jobCard: can(p, "make.job-card", "edit"), qc: can(p, "make.qc", "edit"), indent: can(p, "buy.indent", "create"), dispatch: can(p, "money.invoice", "create"),
    },
  };
}
export type WorkOrderData = NonNullable<Awaited<ReturnType<typeof loadWorkOrder>>>;

// ── Job cards board ────────────────────────────────────────────

export async function loadJobBoard(user: CurrentUser) {
  const cards = await prisma.productionJobCard.findMany({
    where: { companyId: user.companyId, workOrder: { status: { in: ["RELEASED", "IN_PROGRESS"] } } },
    include: { workOrder: { select: { id: true, docNo: true, description: true, customerName: true, dueDate: true, priority: true } } },
    orderBy: [{ workOrder: { dueDate: "asc" } }, { seq: "asc" }],
  });
  const vendors = await prisma.vendor.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const hideCost = isFieldHidden(user.permissions, "WorkOrder", "cost");
  return {
    cards: cards.map((c) => ({
      id: c.id, docNo: c.docNo, stage: c.stage, stageLabel: STAGE_LABEL[c.stage] ?? c.stage, status: c.status, seq: c.seq, operatorName: c.operatorName ?? "", plannedHours: s(c.plannedHours), actualHours: s(c.actualHours),
      outsourced: c.outsourced, vendorId: c.vendorId, vendorName: c.vendorName ?? "", challanNo: c.challanNo ?? "", sentOn: iso(c.sentOn), receivedOn: iso(c.receivedOn), jobWorkCost: hideCost ? null : s(c.jobWorkCost), remarks: c.remarks ?? "",
      woId: c.workOrder.id, woNo: c.workOrder.docNo, woItem: c.workOrder.description, customer: c.workOrder.customerName ?? "", dueDate: iso(c.workOrder.dueDate), priority: c.workOrder.priority,
    })),
    vendors,
    canEdit: can(user.permissions, "make.job-card", "edit"),
  };
}
export type JobBoardData = Awaited<ReturnType<typeof loadJobBoard>>;

// ── QC & test certificates ─────────────────────────────────────

export async function loadQc(user: CurrentUser) {
  const [qc, certs, wos] = await Promise.all([
    prisma.qcInspection.findMany({ where: { companyId: user.companyId }, orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 1000 }),
    prisma.testCertificate.findMany({ where: { companyId: user.companyId }, orderBy: { createdAt: "desc" }, take: 1000 }),
    prisma.workOrder.findMany({ where: { companyId: user.companyId, status: { in: ["RELEASED", "IN_PROGRESS", "COMPLETED"] } }, select: { id: true, docNo: true, description: true, serialNos: true, qty: true } }),
  ]);
  return {
    inspections: qc.map((q) => ({
      id: q.id, docNo: q.docNo, kind: q.kind, status: q.status, result: q.result ?? "", itemName: q.itemName, refNo: q.refNo ?? "", purchaseDocId: q.purchaseDocId, workOrderId: q.workOrderId,
      qtyInspected: s(q.qtyInspected), qtyAccepted: s(q.qtyAccepted), qtyRejected: s(q.qtyRejected), checks: (q.checks as { param: string; spec: string; observed: string; ok: boolean }[] | null) ?? [],
      inspector: q.inspectorName ?? "", inspectedAt: q.inspectedAt?.toISOString() ?? "", remarks: q.remarks ?? "", createdAt: q.createdAt.toISOString(),
    })),
    certs: certs.map((c) => ({
      id: c.id, docNo: c.docNo, workOrderId: c.workOrderId, modelName: c.modelName, serialNo: c.serialNo, customerName: c.customerName ?? "", soNo: c.soNo ?? "", testDate: iso(c.testDate), status: c.status, result: c.result ?? "",
      capacityLph: c.capacityLph, flowRateLph: s(c.flowRateLph), vacuumMbar: s(c.vacuumMbar), heaterKw: s(c.heaterKw), oilTempC: s(c.oilTempC), bdvBeforeKv: s(c.bdvBeforeKv), bdvAfterKv: s(c.bdvAfterKv),
      moistureBeforePpm: s(c.moistureBeforePpm), moistureAfterPpm: s(c.moistureAfterPpm), tests: (c.tests as { name: string; spec: string; observed: string; ok: boolean }[] | null) ?? [], remarks: c.remarks ?? "",
      testedBy: c.testedByName ?? "", witnessedBy: c.witnessedBy ?? "", issuedAt: c.issuedAt?.toISOString() ?? "", issuedBy: c.issuedByName ?? "", cancelledReason: c.cancelledReason ?? "",
    })),
    workOrders: wos.map((w) => ({ id: w.id, label: `${w.docNo} · ${w.description}`, serialNos: w.serialNos, qty: s(w.qty) })),
    perms: { edit: can(user.permissions, "make.qc", "edit"), create: can(user.permissions, "make.qc", "create"), approve: can(user.permissions, "make.qc", "approve"), cancel: can(user.permissions, "make.qc", "cancel") },
  };
}
export type QcData = Awaited<ReturnType<typeof loadQc>>;

// ── MRP ────────────────────────────────────────────────────────

export async function loadMrp(user: CurrentUser) {
  const hideRate = isFieldHidden(user.permissions, "Item", "lastPurchaseRate");
  const rows = await runMrp(user.companyId);
  const woIds = [...new Set(rows.flatMap((r) => r.workOrders))];
  const wos = woIds.length ? await prisma.workOrder.findMany({ where: { companyId: user.companyId, docNo: { in: woIds } }, select: { id: true, docNo: true } }) : [];
  return {
    rows: rows.map((r) => ({ ...r, lastPurchaseRate: hideRate ? null : r.lastPurchaseRate, workOrderLinks: r.workOrders.map((no) => ({ docNo: no, id: wos.find((w) => w.docNo === no)?.id ?? null })) })),
    canIndent: can(user.permissions, "buy.indent", "create"),
    openWorkOrders: await prisma.workOrder.count({ where: { companyId: user.companyId, status: { in: ["DRAFT", "RELEASED", "IN_PROGRESS"] } } }),
  };
}
export type MrpData = Awaited<ReturnType<typeof loadMrp>>;
