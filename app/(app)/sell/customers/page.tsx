import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { loadExtras } from "@/server/queries/record";
import { can } from "@/lib/permissions";
import { DOC_ROUTE } from "@/lib/config";
import { withRevision } from "@/lib/number-series";
import { CustomersView, type CustomerRow } from "./customers-view";
import { customer360 } from "@/server/queries/insights";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("master.customer", "view");
  const { id } = await searchParams;
  const [customers, priceLists, salespeople, openTotals] = await Promise.all([
    prisma.customer.findMany({
      where: { companyId: me.companyId },
      include: { addresses: { where: { isActive: true }, orderBy: { createdAt: "asc" } }, contacts: { where: { isActive: true }, orderBy: { createdAt: "asc" } }, priceList: true },
      orderBy: { name: "asc" },
    }),
    prisma.priceList.findMany({ where: { companyId: me.companyId, isActive: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { companyId: me.companyId, isActive: true, role: { key: { in: ["sales", "owner"] } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.salesDoc.groupBy({ by: ["customerId"], where: { companyId: me.companyId, docType: "SO", status: { in: ["APPROVED", "SENT", "PARTIALLY_CONVERTED"] } }, _sum: { grandTotal: true } }),
  ]);
  const openSo = new Map(openTotals.map((o) => [o.customerId, o._sum.grandTotal?.toString() ?? "0"]));
  const selected = id ? customers.find((c) => c.id === id) : undefined;
  const [extras, docs, c360] = selected
    ? await Promise.all([
        loadExtras(me.companyId, "Customer", [selected.id]),
        prisma.salesDoc.findMany({ where: { companyId: me.companyId, customerId: selected.id, status: { not: "REVISED" } }, orderBy: { docDate: "desc" }, take: 25, select: { id: true, docType: true, docNo: true, revision: true, docDate: true, status: true, grandTotal: true } }),
        customer360(me.companyId, selected.id),
      ])
    : [{ logs: [], attachments: [] }, [], null];

  const rows: CustomerRow[] = customers.map((c) => {
    const bill = c.addresses.find((a) => a.isDefaultBilling) ?? c.addresses[0];
    return {
      id: c.id, code: c.code, name: c.name, type: c.type, pan: c.pan ?? "", phone: c.phone ?? "", email: c.email ?? "", website: c.website ?? "",
      paymentTermsDays: c.paymentTermsDays, creditLimit: c.creditLimit.toString(), openingBalance: c.openingBalance.toString(),
      priceListId: c.priceListId ?? "", priceListName: c.priceList?.name ?? "", salespersonId: c.salespersonId ?? "", notes: c.notes ?? "", isActive: c.isActive,
      gstin: bill?.gstin ?? "", city: bill?.city ?? "", state: bill?.state ?? "", openSoValue: openSo.get(c.id) ?? "0",
      addresses: c.addresses.map((a) => ({ id: a.id, label: a.label, kind: a.kind as "BILLING" | "SITE" | "BOTH", gstin: a.gstin ?? "", line1: a.line1, line2: a.line2 ?? "", city: a.city, state: a.state, stateCode: a.stateCode, pincode: a.pincode, isDefaultBilling: a.isDefaultBilling, isDefaultShipping: a.isDefaultShipping })),
      contacts: c.contacts.map((p) => ({ id: p.id, name: p.name, designation: p.designation ?? "", phone: p.phone ?? "", email: p.email ?? "", isPrimary: p.isPrimary })),
    };
  });

  return (
    <CustomersView
      customers={rows}
      priceLists={priceLists.map((p) => ({ id: p.id, name: p.name }))}
      salespeople={salespeople}
      canCreate={can(me.permissions, "master.customer", "create")}
      canEdit={can(me.permissions, "master.customer", "edit")}
      canQuote={can(me.permissions, "sell.quotation", "create")}
      logs={extras.logs}
      attachments={extras.attachments}
      c360={c360}
      docs={docs.map((d) => ({ id: d.id, type: d.docType, no: withRevision(d.docNo, d.revision), date: d.docDate.toISOString(), status: d.status, total: d.grandTotal.toString(), href: `${DOC_ROUTE[d.docType]}/${d.id}` }))}
    />
  );
}
