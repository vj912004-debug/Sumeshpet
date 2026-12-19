import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { loadExtras } from "@/server/queries/record";
import { can, isFieldHidden } from "@/lib/permissions";
import { ItemsView, type ItemRow } from "./items-view";

export const metadata: Metadata = { title: "Items" };

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("master.item", "view");
  const { id } = await searchParams;
  const showCost = !isFieldHidden(me.permissions, "Item", "standardCost");
  const showLpr = !isFieldHidden(me.permissions, "Item", "lastPurchaseRate");
  const [items, taxRates, uoms, priceLists] = await Promise.all([
    prisma.item.findMany({ where: { companyId: me.companyId }, include: { taxRate: true, uom: true, prices: true }, orderBy: [{ type: "asc" }, { code: "asc" }] }),
    prisma.taxRate.findMany({ where: { companyId: me.companyId, isActive: true }, orderBy: { ratePct: "asc" } }),
    prisma.uom.findMany({ where: { companyId: me.companyId, isActive: true }, orderBy: { code: "asc" } }),
    prisma.priceList.findMany({ where: { companyId: me.companyId, isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] }),
  ]);
  const extras = id ? await loadExtras(me.companyId, "Item", [id], 200, me.permissions) : { logs: [], attachments: [] };
  // Cost fields are removed on the server, not just hidden in the UI.
  const rows: ItemRow[] = items.map((i) => ({
    id: i.id, code: i.code, name: i.name, description: i.description ?? "", type: i.type, hsnSac: i.hsnSac,
    taxRateId: i.taxRateId, taxLabel: i.taxRate.name, ratePct: i.taxRate.ratePct.toString(), uomId: i.uomId, uomCode: i.uom.code,
    reorderLevel: i.reorderLevel?.toString() ?? "", salePrice: i.salePrice.toString(), floorPrice: i.floorPrice.toString(),
    standardCost: showCost ? i.standardCost.toString() : null, lastPurchaseRate: showLpr ? (i.lastPurchaseRate?.toString() ?? "") : null,
    capacityLph: i.capacityLph, stages: i.stages, mounting: i.mounting ?? "", optionGroup: i.optionGroup ?? "", isConfigurable: i.isConfigurable, isActive: i.isActive,
    prices: Object.fromEntries(i.prices.map((p) => [p.priceListId, p.rate.toString()])),
  }));
  return (
    <ItemsView
      items={rows}
      taxRates={taxRates.map((t) => ({ id: t.id, name: t.name }))}
      uoms={uoms.map((u) => ({ id: u.id, code: u.code, name: u.name }))}
      priceLists={priceLists.map((p) => ({ id: p.id, name: p.name }))}
      showCost={showCost}
      canCreate={can(me.permissions, "master.item", "create")}
      canEdit={can(me.permissions, "master.item", "edit")}
      logs={extras.logs}
      attachments={extras.attachments}
    />
  );
}
