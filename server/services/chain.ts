import { prisma } from "../db";
import { withRevision } from "@/lib/number-series";
import { statusLabel } from "@/lib/doc-status";
import { AMC_STATUS_LABEL, CALL_STATUS_LABEL, CONTRACT_STATUS_LABEL, LAB_STATUS_LABEL } from "@/lib/rent-serve";
import { PURCHASE_ROUTE, purchaseStatusLabel, type PurchaseDocType } from "@/lib/purchase";
import { WO_STATUS_LABEL } from "@/lib/make";
import type { Tx } from "./types";

export type ChainEntry = { id: string; type: string; docNo: string; status: string; statusText: string; href: string; current: boolean };

/** Flow order of the chain strip, left to right. */
const TYPE_ORDER = ["LEAD", "QTN", "CPO", "PI", "SO", "AMC", "RC", "SC", "LAB", "IND", "RFQ", "PO", "GRN", "BILL", "PAY", "WO", "TC", "TI", "CN", "DC", "RCPT"];
const SALES = ["QTN", "CPO", "PI", "SO", "TI", "CN"];
const PURCHASE = ["IND", "RFQ", "PO", "GRN", "BILL"];
const SALES_ROUTE: Record<string, string> = { QTN: "/sell/quotations", CPO: "/sell/customer-pos", PI: "/sell/proforma", SO: "/sell/sales-orders", TI: "/money/invoices", CN: "/money/credit-notes" };

/** Record a parent → child link between any two documents. */
export async function linkDocs(tx: Tx, companyId: string, parent: { type: string; id: string; no: string }, child: { type: string; id: string; no: string }) {
  const exists = await tx.documentLink.findFirst({ where: { parentId: parent.id, childId: child.id } });
  if (exists) return;
  await tx.documentLink.create({ data: { companyId, parentType: parent.type, parentId: parent.id, parentNo: parent.no, childType: child.type, childId: child.id, childNo: child.no } });
}

/** Every document linked to `docId`, upstream and downstream, in flow order. */
export async function getChain(docId: string, selfType?: string, tx: Tx = prisma): Promise<ChainEntry[]> {
  const seen = new Map<string, string>();
  const walk = async (id: string, type: string, dir: "up" | "down" | "both") => {
    if (seen.has(id) || seen.size > 40) return;
    seen.set(id, type);
    if (dir !== "down") for (const l of await tx.documentLink.findMany({ where: { childId: id } })) await walk(l.parentId, l.parentType, "up");
    // Down the chain, follow everything; but from an upstream document reached while walking up, do not fan out sideways.
    if (dir !== "up") for (const l of await tx.documentLink.findMany({ where: { parentId: id } })) await walk(l.childId, l.childType, "down");
  };
  let type = selfType;
  if (!type) {
    const s = await tx.salesDoc.findUnique({ where: { id: docId }, select: { docType: true } });
    const p = s ? null : await tx.purchaseDoc.findUnique({ where: { id: docId }, select: { docType: true } });
    type = s?.docType ?? p?.docType ?? "LEAD";
  }
  await walk(docId, type, "both");

  const byType = (t: string) => [...seen.entries()].filter(([, ty]) => ty === t).map(([id]) => id);
  const salesIds = [...seen.entries()].filter(([, t]) => SALES.includes(t)).map(([id]) => id);
  const purchaseIds = [...seen.entries()].filter(([, t]) => PURCHASE.includes(t)).map(([id]) => id);
  const [pdocs, wos, tcs] = await Promise.all([
    purchaseIds.length ? tx.purchaseDoc.findMany({ where: { id: { in: purchaseIds } }, select: { id: true, docType: true, docNo: true, status: true, createdAt: true } }) : [],
    byType("WO").length ? tx.workOrder.findMany({ where: { id: { in: byType("WO") } }, select: { id: true, docNo: true, status: true, createdAt: true } }) : [],
    byType("TC").length ? tx.testCertificate.findMany({ where: { id: { in: byType("TC") } }, select: { id: true, docNo: true, status: true, createdAt: true, workOrderId: true } }) : [],
  ]);
  const [docs, leads, rcs, scs, amcs, labs] = await Promise.all([
    salesIds.length ? tx.salesDoc.findMany({ where: { id: { in: salesIds } }, select: { id: true, docType: true, docNo: true, revision: true, status: true, createdAt: true } }) : [],
    byType("LEAD").length ? tx.lead.findMany({ where: { id: { in: byType("LEAD") } }, select: { id: true, docNo: true, stage: true, createdAt: true } }) : [],
    byType("RC").length ? tx.rentalContract.findMany({ where: { id: { in: byType("RC") } }, select: { id: true, docNo: true, status: true, createdAt: true } }) : [],
    byType("SC").length ? tx.serviceCall.findMany({ where: { id: { in: byType("SC") } }, select: { id: true, docNo: true, status: true, createdAt: true } }) : [],
    byType("AMC").length ? tx.amcContract.findMany({ where: { id: { in: byType("AMC") } }, select: { id: true, docNo: true, status: true, createdAt: true } }) : [],
    byType("LAB").length ? tx.labReport.findMany({ where: { id: { in: byType("LAB") } }, select: { id: true, docNo: true, status: true, createdAt: true } }) : [],
  ]);
  const entries = [
    ...leads.map((l) => ({ id: l.id, type: "LEAD", docNo: l.docNo, status: l.stage, statusText: l.stage.charAt(0) + l.stage.slice(1).toLowerCase(), href: `/sell/leads?id=${l.id}`, at: l.createdAt })),
    ...docs.filter((d) => d.status !== "REVISED" || d.id === docId).map((d) => ({ id: d.id, type: d.docType, docNo: withRevision(d.docNo, d.revision), status: d.status, statusText: statusLabel(d.docType, d.status), href: `${SALES_ROUTE[d.docType]}/${d.id}`, at: d.createdAt })),
    ...rcs.map((d) => ({ id: d.id, type: "RC", docNo: d.docNo, status: d.status, statusText: CONTRACT_STATUS_LABEL[d.status] ?? d.status, href: `/rent/contracts/${d.id}`, at: d.createdAt })),
    ...scs.map((d) => ({ id: d.id, type: "SC", docNo: d.docNo, status: d.status, statusText: CALL_STATUS_LABEL[d.status] ?? d.status, href: `/serve/calls?id=${d.id}`, at: d.createdAt })),
    ...amcs.map((d) => ({ id: d.id, type: "AMC", docNo: d.docNo, status: d.status, statusText: AMC_STATUS_LABEL[d.status] ?? d.status, href: `/serve/amc?id=${d.id}`, at: d.createdAt })),
    ...labs.map((d) => ({ id: d.id, type: "LAB", docNo: d.docNo, status: d.status, statusText: LAB_STATUS_LABEL[d.status] ?? d.status, href: `/serve/lab?id=${d.id}`, at: d.createdAt })),
    ...pdocs.map((d) => ({ id: d.id, type: d.docType, docNo: d.docNo, status: d.status, statusText: purchaseStatusLabel(d.docType, d.status), href: `${PURCHASE_ROUTE[d.docType as PurchaseDocType]}/${d.id}`, at: d.createdAt })),
    ...wos.map((d) => ({ id: d.id, type: "WO", docNo: d.docNo, status: d.status, statusText: WO_STATUS_LABEL[d.status] ?? d.status, href: `/make/work-orders/${d.id}`, at: d.createdAt })),
    ...tcs.map((d) => ({ id: d.id, type: "TC", docNo: d.docNo, status: d.status, statusText: d.status === "ISSUED" ? "Issued" : d.status === "DRAFT" ? "Draft" : "Cancelled", href: `/make/qc?tc=${d.id}`, at: d.createdAt })),
  ];
  entries.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || a.at.getTime() - b.at.getTime());
  return entries.map(({ at: _at, ...e }) => ({ ...e, current: e.id === docId }));
}
