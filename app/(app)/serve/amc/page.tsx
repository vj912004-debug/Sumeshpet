import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadAmc, loadAmcs, loadCustomerPick, loadEquipmentPick } from "@/server/queries/serve";
import { can } from "@/lib/permissions";
import { AmcList } from "@/components/serve/amc-view";

export const metadata: Metadata = { title: "AMC contracts" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("serve.amc", "view");
  const { id } = await searchParams;
  const canCreate = can(me.permissions, "serve.amc", "create");
  const [rows, preview, customers, equipment] = await Promise.all([loadAmcs(me), id ? loadAmc(me, id) : null, canCreate ? loadCustomerPick(me) : [], canCreate ? loadEquipmentPick(me) : []]);
  return <AmcList rows={rows} preview={preview} customers={customers} equipment={equipment} canCreate={canCreate} />;
}
