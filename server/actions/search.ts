"use server";
import { prisma } from "../db";
import { getCurrentUser } from "../session";
import { can } from "@/lib/permissions";
import { DOC_LABEL, DOC_MODULE, DOC_ROUTE } from "@/lib/config";
import { canAccessDoc } from "@/lib/doc-access";
import { statusLabel } from "@/lib/doc-status";
import { withRevision } from "@/lib/number-series";
import { formatINR } from "@/lib/format";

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
