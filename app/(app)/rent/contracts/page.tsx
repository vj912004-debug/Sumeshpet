import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadContract, loadContracts } from "@/server/queries/rent";
import { can } from "@/lib/permissions";
import { ContractList } from "@/components/rent/contract-list";

export const metadata: Metadata = { title: "Rental contracts" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("rent.contract", "view");
  const { id } = await searchParams;
  const [rows, preview] = await Promise.all([loadContracts(me), id ? loadContract(me, id) : null]);
  return <ContractList rows={rows} preview={preview} canCreate={can(me.permissions, "rent.contract", "create")} />;
}
