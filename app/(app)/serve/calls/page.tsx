import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadCall, loadCalls, loadCustomerPick, loadEquipmentPick, loadOnHirePick } from "@/server/queries/serve";
import { can } from "@/lib/permissions";
import { CallList } from "@/components/serve/call-list";

export const metadata: Metadata = { title: "Service calls" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string; new?: string; customer?: string; equipment?: string; rentalMachine?: string; kind?: string }> }) {
  const me = await requirePagePermission("serve.call", "view");
  const sp = await searchParams;
  const canCreate = can(me.permissions, "serve.call", "create");
  const [rows, preview, customers, equipment, onHire] = await Promise.all([
    loadCalls(me), sp.id ? loadCall(me, sp.id) : null,
    canCreate ? loadCustomerPick(me) : [], canCreate ? loadEquipmentPick(me) : [], canCreate ? loadOnHirePick(me) : [],
  ]);
  const prefill = sp.new ? { customerId: sp.customer, equipmentId: sp.equipment, rentalMachineId: sp.rentalMachine, kind: sp.kind } : null;
  return <CallList rows={rows} preview={preview} customers={customers} equipment={equipment} onHire={onHire} canCreate={canCreate} prefill={prefill} />;
}
