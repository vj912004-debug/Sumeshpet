import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { loadExtras } from "@/server/queries/record";
import { can } from "@/lib/permissions";
import { VendorsView, type VendorRow } from "./vendors-view";

export const metadata: Metadata = { title: "Vendors" };

export default async function VendorsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("master.vendor", "view");
  const { id } = await searchParams;
  const vendors = await prisma.vendor.findMany({ where: { companyId: me.companyId }, orderBy: { name: "asc" } });
  const extras = id ? await loadExtras(me.companyId, "Vendor", [id], 200, me.permissions) : { logs: [], attachments: [] };
  const rows: VendorRow[] = vendors.map((v) => ({
    id: v.id, code: v.code, name: v.name, gstin: v.gstin ?? "", pan: v.pan ?? "", line1: v.line1 ?? "", city: v.city ?? "", state: v.state ?? "", stateCode: v.stateCode ?? "",
    pincode: v.pincode ?? "", phone: v.phone ?? "", email: v.email ?? "", tdsSection: v.tdsSection ?? "", paymentTermsDays: v.paymentTermsDays, rating: v.rating, itemsSupplied: v.itemsSupplied ?? "", isActive: v.isActive,
  }));
  return <VendorsView vendors={rows} canCreate={can(me.permissions, "master.vendor", "create")} canEdit={can(me.permissions, "master.vendor", "edit")} logs={extras.logs} attachments={extras.attachments} />;
}
