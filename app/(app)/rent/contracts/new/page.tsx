import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadContractEditorData } from "@/server/queries/rent";
import { isFieldHidden } from "@/lib/permissions";
import { ContractEditor } from "@/components/rent/contract-editor";
import { blankContract } from "@/components/rent/contract-blank";

export const metadata: Metadata = { title: "New rental contract" };

export default async function Page({ searchParams }: { searchParams: Promise<{ machine?: string; from?: string; to?: string; customer?: string }> }) {
  const me = await requirePagePermission("rent.contract", "create");
  const sp = await searchParams;
  const data = await loadContractEditorData(me);
  const iso = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  return <ContractEditor data={data} initial={blankContract(data, { machineId: sp.machine, from: iso(sp.from), to: iso(sp.to), customerId: sp.customer })} showCost={!isFieldHidden(me.permissions, "RentalContract", "margin")} />;
}
