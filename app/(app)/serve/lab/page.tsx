import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadCustomerPick, loadEquipmentPick, loadLabReport, loadLabReports, loadOilParamList } from "@/server/queries/serve";
import { can } from "@/lib/permissions";
import { LabList } from "@/components/serve/lab-view";

export const metadata: Metadata = { title: "Oil lab reports" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string; new?: string; customer?: string; equipment?: string; call?: string }> }) {
  const me = await requirePagePermission("serve.lab", "view");
  const sp = await searchParams;
  const canEdit = can(me.permissions, "serve.lab", "create") || can(me.permissions, "serve.lab", "edit");
  const [rows, preview, params, customers, equipment] = await Promise.all([
    loadLabReports(me), sp.id ? loadLabReport(me, sp.id) : null, loadOilParamList(me), canEdit ? loadCustomerPick(me) : [], canEdit ? loadEquipmentPick(me) : [],
  ]);
  const prefill = sp.new ? { customerId: sp.customer, equipmentId: sp.equipment, callId: sp.call } : null;
  return <LabList rows={rows} preview={preview} params={params} customers={customers} equipment={equipment} canCreate={can(me.permissions, "serve.lab", "create")} prefill={prefill} />;
}
