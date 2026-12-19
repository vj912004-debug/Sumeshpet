import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { loadWorkOrder } from "@/server/queries/make";
import { WorkOrderView } from "@/components/make/work-order-view";

export const metadata: Metadata = { title: "Work order" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePagePermission("make.work-order", "view");
  const { id } = await params;
  const data = await loadWorkOrder(me, id);
  if (!data) notFound();
  const items = data.wo.status === "DRAFT" ? await prisma.item.findMany({ where: { companyId: me.companyId, isActive: true, type: { in: ["RAW", "BOUGHT_OUT", "CONSUMABLE", "SPARE"] } }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }) : [];
  return <WorkOrderView data={data} items={items.map((i) => ({ id: i.id, label: `${i.code} · ${i.name}` }))} />;
}
