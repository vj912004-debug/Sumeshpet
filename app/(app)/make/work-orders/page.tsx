import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadWorkOrders } from "@/server/queries/make";
import { can } from "@/lib/permissions";
import { WorkOrderList } from "@/components/make/work-order-list";

export const metadata: Metadata = { title: "Work orders" };
export default async function Page() {
  const me = await requirePagePermission("make.work-order", "view");
  return <WorkOrderList data={await loadWorkOrders(me)} canCreate={can(me.permissions, "make.work-order", "create")} />;
}
