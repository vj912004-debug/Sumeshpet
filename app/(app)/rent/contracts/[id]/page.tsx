import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/session";
import { loadContract } from "@/server/queries/rent";
import { ContractView } from "@/components/rent/contract-view";

export const metadata: Metadata = { title: "Rental contract" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePagePermission("rent.contract", "view");
  const { id } = await params;
  const data = await loadContract(me, id);
  if (!data) notFound();
  return <div className="mx-auto w-full max-w-5xl"><ContractView data={data} /></div>;
}
