import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { loadExtras } from "@/server/queries/record";
import { can } from "@/lib/permissions";
import { DOC_ROUTE } from "@/lib/config";
import { withRevision } from "@/lib/number-series";
import { LeadsView, type LeadRow } from "./leads-view";

export const metadata: Metadata = { title: "Leads" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("sell.lead", "view");
  const { id } = await searchParams;
  const [leads, owners, customers] = await Promise.all([
    prisma.lead.findMany({ where: { companyId: me.companyId }, include: { customer: { select: { name: true, code: true } } }, orderBy: [{ docDate: "desc" }, { docNo: "desc" }] }),
    prisma.user.findMany({ where: { companyId: me.companyId, isActive: true, role: { key: { in: ["sales", "owner"] } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.customer.findMany({ where: { companyId: me.companyId, isActive: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
  ]);
  const selected = id ? leads.find((l) => l.id === id) : undefined;
  const [activities, links, extras] = selected
    ? await Promise.all([
        prisma.leadActivity.findMany({ where: { leadId: selected.id }, orderBy: { createdAt: "desc" } }),
        prisma.documentLink.findMany({ where: { companyId: me.companyId, parentId: selected.id } }),
        loadExtras(me.companyId, "Lead", [selected.id], 100, me.permissions),
      ])
    : [[], [], { logs: [], attachments: [] }];
  const childDocs = links.length ? await prisma.salesDoc.findMany({ where: { id: { in: links.map((l) => l.childId) } }, select: { id: true, docType: true, docNo: true, revision: true, status: true, grandTotal: true } }) : [];
  const ownerName = new Map(owners.map((o) => [o.id, o.name]));
  const rows: LeadRow[] = leads.map((l) => ({
    id: l.id, docNo: l.docNo, docDate: l.docDate.toISOString().slice(0, 10), stage: l.stage, source: l.source, kind: l.kind, customerId: l.customerId ?? "", customerName: l.customer?.name ?? "",
    companyName: l.companyName, contactName: l.contactName ?? "", phone: l.phone ?? "", email: l.email ?? "", city: l.city ?? "", stateCode: l.stateCode ?? "",
    requirement: l.requirement, estimatedValue: l.estimatedValue.toString(), ownerId: l.ownerId ?? "", ownerName: l.ownerId ? (ownerName.get(l.ownerId) ?? "") : "",
    nextFollowUpAt: l.nextFollowUpAt?.toISOString() ?? null, lostReason: l.lostReason ?? "", score: l.score,
  }));
  return (
    <LeadsView
      leads={rows} owners={owners} customers={customers} meId={me.id}
      canCreate={can(me.permissions, "sell.lead", "create")} canEdit={can(me.permissions, "sell.lead", "edit")}
      canQuote={can(me.permissions, "sell.quotation", "create")} canCreateCustomer={can(me.permissions, "master.customer", "create")}
      activities={activities.map((a) => ({ id: a.id, kind: a.kind, note: a.note, at: a.createdAt.toISOString(), who: a.userName ?? "System" }))}
      docs={childDocs.map((d) => ({ id: d.id, type: d.docType, no: withRevision(d.docNo, d.revision), status: d.status, total: d.grandTotal.toString(), href: `${DOC_ROUTE[d.docType]}/${d.id}` }))}
      logs={extras.logs} attachments={extras.attachments}
    />
  );
}
