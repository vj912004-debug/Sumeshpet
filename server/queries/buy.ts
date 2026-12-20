import "server-only";
import Decimal from "decimal.js";
import { prisma } from "../db";
import type { CurrentUser } from "../session";
import { getChain } from "../services/chain";
import { purchaseBalances } from "../services/purchases";
import { loadExtras } from "./record";
import { can, isFieldHidden } from "@/lib/permissions";
import { PURCHASE_CONVERSIONS, PURCHASE_CONVERTIBLE, PURCHASE_MODULE, PURCHASE_ROUTE, purchaseActions, type PurchaseDocType } from "@/lib/purchase";
import { GST_STATES } from "@/lib/gstin";
import { STOCK_DOC_LABEL } from "@/lib/stock";
import type { PurchaseDocInput, PurchaseLineInput } from "@/lib/schemas/buy";

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const s = (v: { toString(): string } | null | undefined) => (v == null ? "" : v.toString());

export type PurchaseListRow = {
  id: string; docNo: string; docDate: string; vendorName: string; status: string; grandTotal: string | null; requiredBy: string;
  source: string; lineCount: number; matchStatus: string; vendorInvoiceNo: string; dueDate: string; balance: string | null; locationName: string; rfqVendors: number; isAiDrafted: boolean;
};

export async function loadPurchaseList(user: CurrentUser, type: PurchaseDocType): Promise<PurchaseListRow[]> {
  const hideRate = isFieldHidden(user.permissions, "PurchaseDocLine", "rate");
  const [docs, locations] = await Promise.all([
    prisma.purchaseDoc.findMany({
      where: { companyId: user.companyId, docType: type },
      orderBy: [{ docDate: "desc" }, { docNo: "desc" }],
      take: 2000,
      include: { _count: { select: { lines: true } } },
    }),
    prisma.location.findMany({ where: { companyId: user.companyId }, select: { id: true, name: true } }),
  ]);
  const loc = new Map(locations.map((l) => [l.id, l.name]));
  return docs.map((d) => ({
    id: d.id, docNo: d.docNo, docDate: iso(d.docDate), vendorName: d.vendorName ?? (type === "RFQ" ? `${d.rfqVendorIds.length} vendor(s)` : "—"), status: d.status,
    grandTotal: hideRate || type === "IND" || type === "RFQ" ? null : d.grandTotal.toString(), requiredBy: iso(d.requiredBy), source: d.source, lineCount: d._count.lines,
    matchStatus: d.matchStatus ?? "", vendorInvoiceNo: d.vendorInvoiceNo ?? "", dueDate: iso(d.dueDate),
    balance: type === "BILL" && !hideRate ? new Decimal(d.netPayable.toString()).sub(d.paidAmount.toString()).toFixed(2) : null,
    locationName: d.locationId ? (loc.get(d.locationId) ?? "") : "", rfqVendors: d.rfqVendorIds.length, isAiDrafted: d.isAiDrafted,
  }));
}

/** Vendor picker options (bill scan review). */
export async function loadVendorOptions(user: CurrentUser) {
  const vs = await prisma.vendor.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true, gstin: true } });
  return vs.map((v) => ({ value: v.id, label: v.name, hint: [v.code, v.gstin].filter(Boolean).join(" · "), keywords: v.gstin ? [v.gstin] : [] }));
}

export async function loadPurchaseView(user: CurrentUser, type: PurchaseDocType, id: string) {
  const doc = await prisma.purchaseDoc.findFirst({
    where: { id, companyId: user.companyId, docType: type },
    include: { lines: { orderBy: { lineNo: "asc" }, include: { item: { select: { code: true, type: true } } } }, quotes: true, vendor: { select: { code: true, city: true, state: true, phone: true, email: true, pan: true } } },
  });
  if (!doc) return null;
  const hideRate = isFieldHidden(user.permissions, "PurchaseDocLine", "rate");
  const mod = PURCHASE_MODULE[type];
  const srcIds = doc.lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
  const [chain, balances, approvals, extras, location, srcLines, vendors, qc, payments, wo] = await Promise.all([
    getChain(doc.id, type),
    purchaseBalances(doc.id),
    prisma.approvalRequest.findMany({ where: { companyId: user.companyId, docId: doc.id }, orderBy: { createdAt: "desc" } }),
    loadExtras(user.companyId, "PurchaseDoc", [doc.id], 300, user.permissions),
    doc.locationId ? prisma.location.findUnique({ where: { id: doc.locationId }, select: { name: true, code: true } }) : null,
    srcIds.length ? prisma.purchaseDocLine.findMany({ where: { id: { in: srcIds } }, include: { doc: { select: { docNo: true, docType: true } } } }) : [],
    type === "RFQ" || type === "IND" || type === "PO" ? prisma.vendor.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, code: true, name: true, city: true, itemsSupplied: true, rating: true }, orderBy: { name: "asc" } }) : [],
    type === "GRN" ? prisma.qcInspection.findMany({ where: { companyId: user.companyId, purchaseDocId: doc.id }, orderBy: { docNo: "asc" } }) : [],
    type === "BILL" ? prisma.paymentAllocation.findMany({ where: { billId: doc.id }, include: { payment: { select: { id: true, docNo: true, date: true, status: true } } } }) : [],
    doc.workOrderId ? prisma.workOrder.findUnique({ where: { id: doc.workOrderId }, select: { id: true, docNo: true } }) : null,
  ]);
  const balById = new Map(balances.map((b) => [b.lineId, b]));
  const srcById = new Map(srcLines.map((l) => [l.id, l]));
  const R = (v: { toString(): string }) => (hideRate ? null : v.toString());
  const conversions = PURCHASE_CONVERTIBLE.includes(doc.status) ? PURCHASE_CONVERSIONS[type].filter((c) => can(user.permissions, PURCHASE_MODULE[c.to], "create")) : [];
  type MatchLine = { lineNo: number; ok: boolean; issues: string[] };
  const rawNotes = doc.matchNotes as MatchLine[] | { lines?: MatchLine[] } | null;
  const matchLines: MatchLine[] = Array.isArray(rawNotes) ? rawNotes : (rawNotes?.lines ?? []);
  return {
    doc: {
      id: doc.id, docType: type, docNo: doc.docNo, isAiDrafted: doc.isAiDrafted, docDate: iso(doc.docDate), status: doc.status, vendorId: doc.vendorId, vendorName: doc.vendorName ?? "", vendorCode: doc.vendor?.code ?? "",
      vendorGstin: doc.vendorGstin ?? "", vendorCity: [doc.vendor?.city, doc.vendor?.state].filter(Boolean).join(", "), vendorPhone: doc.vendor?.phone ?? "", vendorEmail: doc.vendor?.email ?? "",
      placeOfSupply: `${doc.placeOfSupply} · ${GST_STATES[doc.placeOfSupply] ?? ""}`, isInterState: doc.isInterState,
      subtotal: R(doc.subtotal), discountTotal: R(doc.discountTotal), taxableTotal: R(doc.taxableTotal), cgstTotal: R(doc.cgstTotal), sgstTotal: R(doc.sgstTotal), igstTotal: R(doc.igstTotal),
      roundOff: R(doc.roundOff), grandTotal: R(doc.grandTotal), tdsSection: doc.tdsSection ?? "", tdsRatePct: s(doc.tdsRatePct), tdsAmount: R(doc.tdsAmount), netPayable: R(doc.netPayable), paidAmount: R(doc.paidAmount),
      balance: hideRate ? null : new Decimal(doc.netPayable.toString()).sub(doc.paidAmount.toString()).toFixed(2),
      source: doc.source, requiredBy: iso(doc.requiredBy), locationId: doc.locationId, locationName: location ? `${location.name} (${location.code})` : "", paymentTerms: doc.paymentTerms ?? "", deliveryTerms: doc.deliveryTerms ?? "",
      rfqVendorIds: doc.rfqVendorIds, vendorInvoiceNo: doc.vendorInvoiceNo ?? "", vendorInvoiceDate: iso(doc.vendorInvoiceDate), dueDate: iso(doc.dueDate), challanNo: doc.challanNo ?? "", vehicleNo: doc.vehicleNo ?? "",
      matchStatus: doc.matchStatus ?? "", costCentre: doc.costCentre ?? "", notes: doc.notes ?? "", approvedAt: doc.approvedAt?.toISOString() ?? "", sentAt: doc.sentAt?.toISOString() ?? "",
      cancelledReason: doc.cancelledReason ?? "", workOrder: wo,
    },
    hideRate,
    lines: doc.lines.map((l) => {
      const b = balById.get(l.id);
      const src = l.sourceLineId ? srcById.get(l.sourceLineId) : undefined;
      return {
        id: l.id, lineNo: l.lineNo, itemId: l.itemId, itemCode: l.item?.code ?? "", itemType: l.item?.type ?? "", description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: s(l.qty),
        rate: R(l.rate), discountPct: s(l.discountPct), taxRatePct: s(l.taxRatePct), taxableAmount: R(l.taxableAmount), lineTotal: R(l.lineTotal),
        acceptedQty: s(l.acceptedQty), rejectedQty: s(l.rejectedQty), qcStatus: l.qcStatus ?? "", requiredBy: iso(l.requiredBy),
        remaining: b ? b.remaining : s(l.qty), converted: b ? new Decimal(b.qty).sub(b.remaining).toString() : "0",
        source: src ? `${src.doc.docNo} · line ${src.lineNo}` : "", sourceRate: src && !hideRate ? src.rate.toString() : null,
        match: matchLines.find((m) => m.lineNo === l.lineNo) ?? null,
      };
    }),
    quotes: doc.quotes.map((q) => ({ vendorId: q.vendorId, vendorName: q.vendorName, lineId: q.lineId, rate: R(q.rate), leadDays: q.leadDays, remarks: q.remarks ?? "", isAwarded: q.isAwarded })),
    vendors: vendors.map((v) => ({ id: v.id, label: `${v.name}`, hint: [v.code, v.city, v.itemsSupplied].filter(Boolean).join(" · "), rating: v.rating })),
    qc: qc.map((q) => ({ id: q.id, docNo: q.docNo, itemName: q.itemName, status: q.status, result: q.result ?? "", qtyInspected: s(q.qtyInspected), qtyAccepted: s(q.qtyAccepted), qtyRejected: s(q.qtyRejected), inspector: q.inspectorName ?? "" })),
    payments: payments.map((p) => ({ id: p.payment.id, docNo: p.payment.docNo, date: iso(p.payment.date), status: p.payment.status, amount: R(p.amount) })),
    chain: chain.map((c) => ({ ...c })),
    conversions,
    approvals: approvals.map((a) => ({ id: a.id, status: a.status, reason: a.reason, approverRoleKey: a.approverRoleKey, requestedBy: a.requestedByName ?? "", decidedBy: a.decidedByName ?? "", comment: a.comment ?? "", createdAt: a.createdAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? "" })),
    actions: purchaseActions(type, doc.status),
    extras,
    perms: { roleKey: user.permissions.roleKey, view: true, create: can(user.permissions, mod, "create"), edit: can(user.permissions, mod, "edit"), approve: can(user.permissions, mod, "approve"), cancel: can(user.permissions, mod, "cancel"), awardPo: can(user.permissions, "buy.po", "create"), qc: can(user.permissions, "make.qc", "edit") },
  };
}
export type PurchaseViewData = NonNullable<Awaited<ReturnType<typeof loadPurchaseView>>>;

export type BuyEditorItem = { id: string; code: string; name: string; type: string; hsnSac: string; uomCode: string; ratePct: string; lastRate: string | null };

export async function loadPurchaseEditorData(user: CurrentUser) {
  const hideRate = isFieldHidden(user.permissions, "PurchaseDocLine", "rate") || isFieldHidden(user.permissions, "Item", "lastPurchaseRate");
  const [vendors, items, locations, wos] = await Promise.all([
    prisma.vendor.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true, city: true, stateCode: true, gstin: true, tdsSection: true, paymentTermsDays: true, itemsSupplied: true, pan: true } }),
    prisma.item.findMany({ where: { companyId: user.companyId, isActive: true, type: { not: "FINISHED" } }, include: { uom: true, taxRate: true }, orderBy: [{ type: "asc" }, { code: "asc" }] }),
    prisma.location.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, kind: true } }),
    prisma.workOrder.findMany({ where: { companyId: user.companyId, status: { in: ["DRAFT", "RELEASED", "IN_PROGRESS"] } }, select: { id: true, docNo: true, description: true }, orderBy: { docNo: "desc" } }),
  ]);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: user.companyId }, select: { stateCode: true } });
  return {
    companyStateCode: company.stateCode,
    hideRate,
    vendors: vendors.map((v) => ({ id: v.id, code: v.code, name: v.name, city: v.city ?? "", stateCode: v.stateCode ?? company.stateCode, gstin: v.gstin ?? "", tdsSection: v.tdsSection ?? "", paymentTermsDays: v.paymentTermsDays, itemsSupplied: v.itemsSupplied ?? "", pan: v.pan ?? "" })),
    items: items.map((i): BuyEditorItem => ({ id: i.id, code: i.code, name: i.name, type: i.type, hsnSac: i.hsnSac, uomCode: i.uom.code, ratePct: i.taxRate.ratePct.toString(), lastRate: hideRate ? null : (i.lastPurchaseRate?.toString() ?? null) })),
    locations: locations.map((l) => ({ id: l.id, label: `${l.name} (${l.code})`, kind: l.kind })),
    workOrders: wos.map((w) => ({ id: w.id, label: `${w.docNo} · ${w.description}` })),
  };
}
export type PurchaseEditorData = Awaited<ReturnType<typeof loadPurchaseEditorData>>;

export async function loadPurchaseInput(user: CurrentUser, type: PurchaseDocType, id: string): Promise<(PurchaseDocInput & { status: string; docNo: string; sourceLabels: Record<string, string> }) | null> {
  const d = await prisma.purchaseDoc.findFirst({ where: { id, companyId: user.companyId, docType: type }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  if (!d) return null;
  const hideRate = isFieldHidden(user.permissions, "PurchaseDocLine", "rate");
  const srcIds = d.lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
  const src = srcIds.length ? await prisma.purchaseDocLine.findMany({ where: { id: { in: srcIds } }, include: { doc: { select: { docNo: true } } } }) : [];
  return {
    id: d.id, docType: type, status: d.status, docNo: d.docNo, docDate: iso(d.docDate), vendorId: d.vendorId, requiredBy: iso(d.requiredBy), locationId: d.locationId,
    paymentTerms: d.paymentTerms ?? "", deliveryTerms: d.deliveryTerms ?? "", rfqVendorIds: d.rfqVendorIds, vendorInvoiceNo: d.vendorInvoiceNo ?? "", vendorInvoiceDate: iso(d.vendorInvoiceDate),
    challanNo: d.challanNo ?? "", vehicleNo: d.vehicleNo ?? "", tdsSection: d.tdsSection ?? "", costCentre: d.costCentre ?? "", notes: d.notes ?? "", source: d.source as "MANUAL", workOrderId: d.workOrderId,
    lines: d.lines.map((l): PurchaseLineInput => ({
      itemId: l.itemId, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: l.qty.toString(), rate: hideRate ? "0" : l.rate.toString(), discountPct: l.discountPct.toString(), taxRatePct: l.taxRatePct.toString(),
      sourceLineId: l.sourceLineId, acceptedQty: l.acceptedQty?.toString() ?? "", rejectedQty: l.rejectedQty?.toString() ?? "", requiredBy: iso(l.requiredBy), workOrderId: l.workOrderId,
    })),
    sourceLabels: Object.fromEntries(src.map((x) => [x.id, `${x.doc.docNo} · line ${x.lineNo}`])),
  };
}

// ── Stock ──────────────────────────────────────────────────────

export async function loadStock(user: CurrentUser) {
  const hideValue = isFieldHidden(user.permissions, "StockLedger", "value");
  const [locations, balances, items, docs, vendors, wos] = await Promise.all([
    prisma.location.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: { code: "asc" } }),
    prisma.stockBalance.findMany({ where: { companyId: user.companyId }, include: { item: { include: { uom: true } }, location: { select: { code: true, name: true } } } }),
    prisma.item.findMany({ where: { companyId: user.companyId, isActive: true, type: { in: ["RAW", "BOUGHT_OUT", "CONSUMABLE", "FINISHED", "SPARE"] } }, include: { uom: true }, orderBy: { code: "asc" } }),
    prisma.stockDoc.findMany({ where: { companyId: user.companyId }, orderBy: [{ docDate: "desc" }, { docNo: "desc" }], take: 500, include: { lines: { orderBy: { lineNo: "asc" } } } }),
    prisma.vendor.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.workOrder.findMany({ where: { companyId: user.companyId, status: { in: ["RELEASED", "IN_PROGRESS"] } }, select: { id: true, docNo: true, description: true } }),
  ]);
  const locName = new Map(locations.map((l) => [l.id, `${l.name}`]));
  const byItem = new Map<string, { qty: Decimal; value: Decimal; at: Record<string, string> }>();
  for (const b of balances) {
    const e = byItem.get(b.itemId) ?? { qty: new Decimal(0), value: new Decimal(0), at: {} };
    e.qty = e.qty.add(b.qty.toString()); e.value = e.value.add(b.value.toString()); e.at[b.locationId] = b.qty.toString();
    byItem.set(b.itemId, e);
  }
  const today = new Date().toISOString().slice(0, 10);
  return {
    hideValue,
    locations: locations.map((l) => ({ id: l.id, code: l.code, name: l.name, kind: l.kind, allowNegative: l.allowNegative })),
    items: items.map((i) => {
      const e = byItem.get(i.id);
      const qty = e?.qty ?? new Decimal(0);
      return {
        id: i.id, code: i.code, name: i.name, type: i.type, uomCode: i.uom.code, qty: qty.toString(), value: hideValue ? null : (e?.value.toFixed(2) ?? "0.00"),
        rate: hideValue || !e || e.qty.lte(0) ? null : e.value.div(e.qty).toFixed(2), reorderLevel: i.reorderLevel?.toString() ?? "", at: e?.at ?? {},
        low: i.reorderLevel != null && qty.lte(i.reorderLevel.toString()),
      };
    }),
    docs: docs.map((d) => ({
      id: d.id, docType: d.docType, label: STOCK_DOC_LABEL[d.docType] ?? d.docType, docNo: d.docNo, docDate: iso(d.docDate), status: d.status,
      from: d.fromLocationId ? (locName.get(d.fromLocationId) ?? "") : "", to: d.toLocationId ? (locName.get(d.toLocationId) ?? "") : "", fromLocationId: d.fromLocationId, toLocationId: d.toLocationId,
      partyName: d.partyName ?? "", returnable: d.returnable, expectedReturn: iso(d.expectedReturn), returnedAt: d.returnedAt?.toISOString() ?? "", purpose: d.purpose ?? "", reason: d.reason ?? "", vehicleNo: d.vehicleNo ?? "",
      overdue: d.docType === "GATEPASS" && d.returnable && d.status === "POSTED" && !!d.expectedReturn && iso(d.expectedReturn) < today, workOrderId: d.workOrderId, postedBy: d.postedByName ?? "",
      cancelledReason: d.cancelledReason ?? "",
      lines: d.lines.map((l) => ({ id: l.id, itemId: l.itemId, description: l.description, uomCode: l.uomCode, qty: l.qty.toString(), systemQty: s(l.systemQty), countedQty: s(l.countedQty), serialNo: l.serialNo ?? "", note: l.note ?? "" })),
    })),
    vendors,
    workOrders: wos.map((w) => ({ id: w.id, label: `${w.docNo} · ${w.description}` })),
  };
}
export type StockData = Awaited<ReturnType<typeof loadStock>>;

export async function loadItemLedger(user: CurrentUser, itemId: string) {
  const hideValue = isFieldHidden(user.permissions, "StockLedger", "value");
  const rows = await prisma.stockLedger.findMany({ where: { companyId: user.companyId, itemId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 300, include: { location: { select: { name: true } } } });
  return rows.map((r) => ({
    id: r.id, date: iso(r.date), location: r.location.name, qtyIn: r.qtyIn.toString(), qtyOut: r.qtyOut.toString(), balanceQty: r.balanceQty.toString(),
    rate: hideValue ? null : r.rate.toFixed(2), value: hideValue ? null : r.value.toString(), refType: r.refType, refNo: r.refNo, refId: r.refId, serialNo: r.serialNo ?? "", note: r.note ?? "",
    href: refHref(r.refType, r.refId),
  }));
}

function refHref(refType: string, refId: string) {
  if (refType === "GRN") return `${PURCHASE_ROUTE.GRN}/${refId}`;
  if (refType === "DISPATCH") return `/money/invoices/${refId}`;
  if (refType === "WO_RECEIPT") return `/make/work-orders/${refId}`;
  if (["ISSUE", "RETURN", "TRANSFER", "ADJUST", "OPENING"].includes(refType)) return `/buy/stock?tab=docs&doc=${refId}`;
  return "";
}
