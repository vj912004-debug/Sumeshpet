"use server";
import { prisma } from "../db";
import { getCurrentUser } from "../session";
import { can } from "@/lib/permissions";
import { DOC_LABEL, DOC_MODULE, DOC_ROUTE } from "@/lib/config";
import { canAccessDoc } from "@/lib/doc-access";
import { statusLabel } from "@/lib/doc-status";
import { withRevision } from "@/lib/number-series";
import { formatDate, formatINR } from "@/lib/format";
import { AMC_STATUS_LABEL, CALL_KIND_LABEL, CALL_STATUS_LABEL, CONTRACT_STATUS_LABEL } from "@/lib/rent-serve";

export type SearchHit = { id: string; kind: string; title: string; subtitle?: string; href: string };

/**
 * Global search for the command palette. Phase 0 indexes platform records;
 * each module registers its own searchable entities as it is built
 * (pg_trgm similarity on doc numbers, names, GSTIN, serials).
 */
export async function globalSearch(q: string): Promise<SearchHit[]> {
  const user = await getCurrentUser();
  if (!user) return [];
  const term = q.trim();
  if (term.length < 2) return [];
  const hits: SearchHit[] = [];
  const contains = { contains: term, mode: "insensitive" as const };

  const co = user.companyId;
  const p = user.permissions;
  const tasks: Promise<void>[] = [];

  // Sales documents by number, customer, or customer PO number
  const docTypes = ["QTN", "CPO", "PI", "SO", "TI"].filter((t) => t === "TI" ? ["RENTAL", "SERVICE", "MACHINE"].some((k) => canAccessDoc(p, t, k)) : can(p, DOC_MODULE[t]!));
  if (docTypes.length) tasks.push((async () => {
    const docs = await prisma.salesDoc.findMany({
      where: { companyId: co, docType: { in: docTypes }, status: { not: "REVISED" }, OR: [{ docNo: contains }, { customerName: contains }, { customerPoNo: contains }, { billingGstin: contains }] },
      orderBy: { docDate: "desc" }, take: 8,
      select: { id: true, docType: true, kind: true, docNo: true, revision: true, customerName: true, status: true, grandTotal: true },
    });
    hits.push(...docs.filter((d) => canAccessDoc(p, d.docType, d.kind)).map((d) => ({ id: d.id, kind: DOC_LABEL[d.docType] ?? d.docType, title: `${withRevision(d.docNo, d.revision)} · ${d.customerName}`, subtitle: `${statusLabel(d.docType, d.status)} · ${formatINR(d.grandTotal.toString())}`, href: `${DOC_ROUTE[d.docType]}/${d.id}` })));
  })());
  if (can(p, "sell.lead")) tasks.push((async () => {
    const leads = await prisma.lead.findMany({ where: { companyId: co, OR: [{ docNo: contains }, { companyName: contains }, { contactName: contains }, { phone: contains }] }, orderBy: { docDate: "desc" }, take: 5 });
    hits.push(...leads.map((l) => ({ id: l.id, kind: "Lead", title: `${l.docNo} · ${l.companyName}`, subtitle: l.requirement.slice(0, 80), href: `/sell/leads?id=${l.id}` })));
  })());
  if (can(p, "master.customer")) tasks.push((async () => {
    const cs = await prisma.customer.findMany({ where: { companyId: co, OR: [{ name: contains }, { code: contains }, { addresses: { some: { gstin: contains } } }, { addresses: { some: { city: contains } } }] }, take: 6, include: { addresses: { where: { isDefaultBilling: true }, take: 1 } } });
    hits.push(...cs.map((c) => ({ id: c.id, kind: "Customer", title: c.name, subtitle: [c.code, c.addresses[0]?.gstin, c.addresses[0]?.city].filter(Boolean).join(" · "), href: `/sell/customers?id=${c.id}` })));
  })());
  if (can(p, "master.item")) tasks.push((async () => {
    const items = await prisma.item.findMany({ where: { companyId: co, OR: [{ name: contains }, { code: contains }, { hsnSac: { startsWith: term } }] }, take: 6 });
    hits.push(...items.map((i) => ({ id: i.id, kind: "Item", title: `${i.code} · ${i.name}`, subtitle: `HSN ${i.hsnSac}`, href: `/buy/items?id=${i.id}` })));
  })());
  if (can(p, "master.vendor")) tasks.push((async () => {
    const vs = await prisma.vendor.findMany({ where: { companyId: co, OR: [{ name: contains }, { code: contains }, { gstin: contains }] }, take: 5 });
    hits.push(...vs.map((v) => ({ id: v.id, kind: "Vendor", title: v.name, subtitle: [v.code, v.gstin, v.city].filter(Boolean).join(" · "), href: `/buy/vendors?id=${v.id}` })));
  })());
  // Phase 2: rent and serve
  if (can(p, "rent.fleet")) tasks.push((async () => {
    const ms = await prisma.rentalMachine.findMany({ where: { companyId: co, OR: [{ code: contains }, { serialNo: contains }, { name: contains }] }, take: 5 });
    hits.push(...ms.map((m) => ({ id: m.id, kind: "Fleet machine", title: `${m.code} · ${m.name}`, subtitle: `Serial ${m.serialNo} · ${m.location}`, href: `/rent/fleet?id=${m.id}` })));
  })());
  if (can(p, "rent.contract")) tasks.push((async () => {
    const cs = await prisma.rentalContract.findMany({ where: { companyId: co, OR: [{ docNo: contains }, { customerName: contains }, { customerPoNo: contains }] }, orderBy: { docDate: "desc" }, take: 5 });
    hits.push(...cs.map((c) => ({ id: c.id, kind: "Rental contract", title: `${c.docNo} · ${c.customerName}`, subtitle: `${CONTRACT_STATUS_LABEL[c.status] ?? c.status} · to ${formatDate(c.currentEndDate)}`, href: `/rent/contracts/${c.id}` })));
  })());
  if (can(p, "serve.call")) tasks.push((async () => {
    const cs = await prisma.serviceCall.findMany({ where: { companyId: co, OR: [{ docNo: contains }, { customerName: contains }, { siteCity: contains }, { equipment: { serialNo: contains } }] }, orderBy: { reportedAt: "desc" }, take: 6 });
    hits.push(...cs.map((c) => ({ id: c.id, kind: "Service call", title: `${c.docNo} · ${c.customerName}`, subtitle: `${CALL_KIND_LABEL[c.kind] ?? c.kind} · ${CALL_STATUS_LABEL[c.status] ?? c.status}`, href: `/serve/calls?id=${c.id}` })));
  })());
  if (can(p, "serve.equipment")) tasks.push((async () => {
    const es = await prisma.customerEquipment.findMany({ where: { companyId: co, OR: [{ name: contains }, { serialNo: contains }, { customer: { name: contains } }] }, include: { customer: { select: { name: true } } }, take: 5 });
    hits.push(...es.map((e) => ({ id: e.id, kind: "Equipment", title: e.name, subtitle: [e.customer.name, e.serialNo].filter(Boolean).join(" · "), href: `/serve/equipment?id=${e.id}` })));
  })());
  if (can(p, "serve.amc")) tasks.push((async () => {
    const as = await prisma.amcContract.findMany({ where: { companyId: co, OR: [{ docNo: contains }, { customerName: contains }] }, orderBy: { docDate: "desc" }, take: 4 });
    hits.push(...as.map((a) => ({ id: a.id, kind: "AMC", title: `${a.docNo} · ${a.customerName}`, subtitle: `${AMC_STATUS_LABEL[a.status] ?? a.status} · to ${formatDate(a.endDate)}`, href: `/serve/amc?id=${a.id}` })));
  })());
  if (can(p, "serve.lab")) tasks.push((async () => {
    const ls = await prisma.labReport.findMany({ where: { companyId: co, OR: [{ docNo: contains }, { sampleNo: contains }, { customerName: contains }] }, orderBy: { docDate: "desc" }, take: 4 });
    hits.push(...ls.map((l) => ({ id: l.id, kind: "Lab report", title: `${l.docNo} · ${l.customerName}`, subtitle: `Sample ${l.sampleNo}`, href: `/serve/lab?id=${l.id}` })));
  })());
  if (can(p, "serve.site-report")) tasks.push((async () => {
    const rs = await prisma.siteReport.findMany({ where: { companyId: co, docNo: contains }, include: { visit: { include: { call: { select: { customerName: true } } } } }, take: 4 });
    hits.push(...rs.map((r) => ({ id: r.id, kind: "Site report", title: `${r.docNo} · ${r.visit.call.customerName}`, href: `/serve/site-reports?id=${r.id}` })));
  })());
  await Promise.all(tasks);

  if (can(user.permissions, "settings.users")) {
    const users = await prisma.user.findMany({
      where: { companyId: user.companyId, OR: [{ name: contains }, { email: contains }] },
      take: 5,
      include: { role: true },
    });
    hits.push(...users.map((u) => ({ id: u.id, kind: "User", title: u.name, subtitle: `${u.email} · ${u.role?.name ?? "No role"}`, href: `/settings/users?id=${u.id}` })));
  }
  if (can(user.permissions, "settings.company")) {
    const branches = await prisma.branch.findMany({
      where: { companyId: user.companyId, OR: [{ name: contains }, { code: contains }, { gstin: contains }, { city: contains }] },
      take: 5,
    });
    hits.push(...branches.map((b) => ({ id: b.id, kind: "Branch", title: b.name, subtitle: `${b.code} · ${b.city}`, href: `/settings/company` })));
  }
  if (can(user.permissions, "settings.audit")) {
    const logs = await prisma.auditLog.findMany({
      where: { companyId: user.companyId, OR: [{ label: contains }, { entity: contains }] },
      orderBy: { createdAt: "desc" },
      take: 5,
    });
    hits.push(...logs.map((l) => ({ id: l.id, kind: "Audit", title: `${l.entity} · ${l.label ?? l.entityId}`, subtitle: `${l.action} by ${l.userName ?? "System"}`, href: `/settings/audit?id=${l.id}` })));
  }
  return hits;
}
