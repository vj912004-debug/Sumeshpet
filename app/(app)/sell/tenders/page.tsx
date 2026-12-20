import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { isoDate, todayIst } from "@/lib/dates";
import { loadExtras } from "@/server/queries/record";
import { TendersView } from "./tenders-view";

export const metadata: Metadata = { title: "Tenders" };

export default async function TendersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("sell.tender", "view");
  const sp = await searchParams;
  const [rows, customers, quotes] = await Promise.all([
    prisma.tender.findMany({ where: { companyId: me.companyId }, orderBy: [{ dueDate: "desc" }], take: 500 }),
    prisma.customer.findMany({ where: { companyId: me.companyId, isActive: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.salesDoc.findMany({ where: { companyId: me.companyId, docType: "QTN", status: { notIn: ["CANCELLED"] } }, select: { id: true, docNo: true, customerName: true, customerId: true }, orderBy: { createdAt: "desc" }, take: 300 }),
  ]);
  const custName = new Map(customers.map((c) => [c.id, c.name]));
  const qtn = new Map(quotes.map((q) => [q.id, q.docNo]));
  const sel = sp.id ? rows.find((r) => r.id === sp.id) : undefined;
  const extras = sel ? await loadExtras(me.companyId, "Tender", [sel.id], 200, me.permissions) : null;
  return (
    <TendersView
      canCreate={can(me.permissions, "sell.tender", "create")}
      canEdit={can(me.permissions, "sell.tender", "edit")}
      today={todayIst()}
      extras={extras}
      customers={customers.map((c) => ({ value: c.id, label: c.name, hint: c.code }))}
      quotes={quotes.map((q) => ({ value: q.id, label: q.docNo, hint: q.customerName, customerId: q.customerId }))}
      rows={rows.map((t) => ({
        id: t.id, tenderNo: t.tenderNo, title: t.title, authority: t.authority, customerId: t.customerId, customer: t.customerId ? custName.get(t.customerId) ?? null : null,
        portal: t.portal, publishedOn: t.publishedOn ? isoDate(t.publishedOn) : null, dueDate: isoDate(t.dueDate), status: t.status,
        estimatedValue: t.estimatedValue.toString(), quotedValue: t.quotedValue?.toString() ?? null, emdAmount: t.emdAmount.toString(), emdMode: t.emdMode, emdRef: t.emdRef,
        emdRefundedOn: t.emdRefundedOn ? isoDate(t.emdRefundedOn) : null, bgNo: t.bgNo, bgBank: t.bgBank, bgAmount: t.bgAmount?.toString() ?? null,
        bgExpiry: t.bgExpiry ? isoDate(t.bgExpiry) : null, quotationId: t.quotationId, quotationNo: t.quotationId ? qtn.get(t.quotationId) ?? null : null, notes: t.notes,
      }))}
    />
  );
}
