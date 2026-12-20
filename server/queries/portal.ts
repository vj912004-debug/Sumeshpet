import "server-only";
import Decimal from "decimal.js";
import { prisma } from "../db";
import { todayIst } from "@/lib/dates";
import type { PortalUser } from "../session";

/**
 * Customer-portal reads. Every query is scoped to the portal user's own company
 * AND customer; nothing here ever returns cost, margin or internal notes.
 */

const d0 = (s: string) => new Date(`${s}T00:00:00Z`);
const num = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0).toNumber();

const scope = (p: PortalUser) => ({ companyId: p.companyId, customerId: p.customerId });

/** Sales documents a customer may see: issued ones only (never drafts or internal approvals). */
const VISIBLE = { QTN: ["APPROVED", "SENT", "PARTIALLY_CONVERTED", "CONVERTED", "LOST"], PI: ["APPROVED", "SENT", "PARTIALLY_CONVERTED", "CONVERTED"], SO: ["APPROVED", "SENT", "PARTIALLY_CONVERTED", "CONVERTED", "CLOSED"], TI: ["APPROVED", "SENT"], CN: ["APPROVED", "SENT"] } as const;

export type PortalDocType = keyof typeof VISIBLE;

function visibleWhere(p: PortalUser, types: PortalDocType[]) {
  return { ...scope(p), OR: types.map((t) => ({ docType: t, status: { in: [...VISIBLE[t]] } })) };
}

export async function portalHome(p: PortalUser) {
  const today = todayIst();
  const [invoices, rentals, calls, quotes, equipment] = await Promise.all([
    prisma.salesDoc.findMany({ where: visibleWhere(p, ["TI"]), select: { grandTotal: true, paidAmount: true, dueDate: true } }),
    prisma.rentalContract.count({ where: { ...scope(p), status: { in: ["ACTIVE", "CONFIRMED"] } } }),
    prisma.serviceCall.count({ where: { ...scope(p), status: { notIn: ["CLOSED", "CANCELLED"] } } }),
    prisma.salesDoc.count({ where: { ...scope(p), docType: "QTN", status: "SENT" } }),
    prisma.customerEquipment.count({ where: { ...scope(p), isActive: true } }),
  ]);
  let outstanding = new Decimal(0), overdue = new Decimal(0);
  for (const i of invoices) {
    const bal = new Decimal(i.grandTotal).minus(i.paidAmount);
    if (bal.lte(0)) continue;
    outstanding = outstanding.plus(bal);
    if (i.dueDate && i.dueDate < d0(today)) overdue = overdue.plus(bal);
  }
  const ob = await prisma.openingBill.findMany({ where: { companyId: p.companyId, partyType: "CUSTOMER", partyId: p.customerId }, select: { amount: true, paidAmount: true, dueDate: true } });
  for (const b of ob) {
    const bal = new Decimal(b.amount).minus(b.paidAmount);
    if (bal.lte(0)) continue;
    outstanding = outstanding.plus(bal);
    if (b.dueDate && b.dueDate < d0(today)) overdue = overdue.plus(bal);
  }
  return { outstanding: outstanding.toNumber(), overdue: overdue.toNumber(), activeRentals: rentals, openCalls: calls, quotesAwaiting: quotes, equipment };
}

export async function portalDocs(p: PortalUser, types: PortalDocType[]) {
  const rows = await prisma.salesDoc.findMany({
    where: visibleWhere(p, types),
    orderBy: [{ docDate: "desc" }, { docNo: "desc" }],
    take: 200,
    select: { id: true, docType: true, docNo: true, revision: true, docDate: true, status: true, subject: true, grandTotal: true, paidAmount: true, dueDate: true, validUntil: true, customerPoNo: true },
  });
  const today = d0(todayIst());
  return rows.map((r) => {
    const balance = r.docType === "TI" ? Math.max(0, num(r.grandTotal) - num(r.paidAmount)) : 0;
    return { ...r, grandTotal: num(r.grandTotal), paidAmount: num(r.paidAmount), balance, overdue: balance > 0 && !!r.dueDate && r.dueDate < today };
  });
}

export async function portalReceipts(p: PortalUser) {
  const rows = await prisma.receipt.findMany({ where: { ...scope(p), status: "POSTED" }, orderBy: { date: "desc" }, take: 100, select: { id: true, docNo: true, date: true, amount: true, tdsAmount: true, mode: true, reference: true } });
  return rows.map((r) => ({ ...r, amount: num(r.amount), tdsAmount: num(r.tdsAmount) }));
}

export async function portalOpeningBills(p: PortalUser) {
  const rows = await prisma.openingBill.findMany({ where: { companyId: p.companyId, partyType: "CUSTOMER", partyId: p.customerId }, orderBy: { billDate: "desc" } });
  return rows.map((b) => ({ id: b.id, billNo: b.billNo, billDate: b.billDate, dueDate: b.dueDate, amount: num(b.amount), balance: Math.max(0, num(b.amount) - num(b.paidAmount)) })).filter((b) => b.balance > 0);
}

export async function portalRentals(p: PortalUser) {
  const rows = await prisma.rentalContract.findMany({
    where: { ...scope(p), status: { not: "DRAFT" } },
    orderBy: { docDate: "desc" },
    take: 100,
    include: { lines: { include: { machine: { select: { name: true, serialNo: true } } } } },
  });
  return rows.map((c) => ({
    id: c.id, docNo: c.docNo, status: c.status, startDate: c.startDate, currentEndDate: c.currentEndDate, billingBasis: c.billingBasis,
    site: (c.siteAddress as { label?: string; city?: string } | null)?.city ?? null,
    machines: c.lines.map((l) => ({ name: l.machine.name, serialNo: l.machine.serialNo, status: l.status, dispatchedAt: l.dispatchedAt, returnedAt: l.returnedAt })),
  }));
}

export async function portalCalls(p: PortalUser) {
  const rows = await prisma.serviceCall.findMany({
    where: scope(p),
    orderBy: { reportedAt: "desc" },
    take: 100,
    include: { equipment: { select: { name: true, serialNo: true } }, visits: { orderBy: { plannedDate: "asc" }, select: { docNo: true, plannedDate: true, status: true, report: { select: { id: true, docNo: true, status: true } } } } },
  });
  return rows.map((c) => ({
    id: c.id, docNo: c.docNo, reportedAt: c.reportedAt, kind: c.kind, priority: c.priority, status: c.status, description: c.description, resolution: c.resolution,
    equipment: c.equipment ? `${c.equipment.name}${c.equipment.serialNo ? ` · ${c.equipment.serialNo}` : ""}` : null,
    resolvedAt: c.resolvedAt,
    visits: c.visits.map((v) => ({ docNo: v.docNo, plannedDate: v.plannedDate, status: v.status, reportId: v.report && v.report.status !== "REJECTED" ? v.report.id : null, reportNo: v.report?.docNo ?? null })),
  }));
}

export async function portalEquipment(p: PortalUser) {
  return prisma.customerEquipment.findMany({ where: { ...scope(p), isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, serialNo: true, kind: true, make: true, ratingKva: true, warrantyUntil: true, oilVerdict: true, oilCheckedAt: true } });
}

/** Certificates and reports: factory test certificates, issued lab reports, verified site reports. */
export async function portalCertificates(p: PortalUser) {
  const soNos = (await prisma.salesDoc.findMany({ where: { ...scope(p), docType: "SO" }, select: { id: true } })).map((s) => s.id);
  const [tcs, labs, sites] = await Promise.all([
    soNos.length
      ? prisma.testCertificate.findMany({ where: { companyId: p.companyId, status: "ISSUED", workOrderId: { in: (await prisma.workOrder.findMany({ where: { companyId: p.companyId, soId: { in: soNos } }, select: { id: true } })).map((w) => w.id) } }, orderBy: { testDate: "desc" }, select: { id: true, docNo: true, modelName: true, serialNo: true, testDate: true, result: true } })
      : [],
    prisma.labReport.findMany({ where: { ...scope(p), status: "ISSUED" }, orderBy: { docDate: "desc" }, take: 100, select: { id: true, docNo: true, docDate: true, sampleNo: true, verdict: true } }),
    prisma.siteReport.findMany({ where: { companyId: p.companyId, status: "VERIFIED", visit: { call: { customerId: p.customerId } } }, orderBy: { completedAt: "desc" }, take: 100, select: { id: true, docNo: true, completedAt: true, workDone: true, visit: { select: { call: { select: { docNo: true } } } } } }),
  ]);
  return {
    testCerts: tcs,
    labReports: labs,
    siteReports: sites.map((s) => ({ id: s.id, docNo: s.docNo, completedAt: s.completedAt, workDone: s.workDone, callNo: s.visit.call.docNo })),
  };
}

export type PortalPdfKind = "doc" | "tc" | "lab" | "site";

/** Ownership check for a portal PDF download. Returns the id when the customer may see it. */
export async function portalCanSee(p: PortalUser, kind: PortalPdfKind, id: string): Promise<boolean> {
  if (kind === "doc") {
    return !!(await prisma.salesDoc.findFirst({ where: { id, ...visibleWhere(p, ["QTN", "PI", "SO", "TI", "CN"]) }, select: { id: true } }));
  }
  if (kind === "lab") return !!(await prisma.labReport.findFirst({ where: { id, ...scope(p), status: "ISSUED" }, select: { id: true } }));
  if (kind === "site") return !!(await prisma.siteReport.findFirst({ where: { id, companyId: p.companyId, status: "VERIFIED", visit: { call: { customerId: p.customerId } } }, select: { id: true } }));
  const tc = await prisma.testCertificate.findFirst({ where: { id, companyId: p.companyId, status: "ISSUED" }, select: { workOrderId: true } });
  if (!tc) return false;
  const wo = await prisma.workOrder.findFirst({ where: { id: tc.workOrderId }, select: { soId: true } });
  if (!wo?.soId) return false;
  return !!(await prisma.salesDoc.findFirst({ where: { id: wo.soId, ...scope(p) }, select: { id: true } }));
}
