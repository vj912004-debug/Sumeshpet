import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/server/session";
import { loadContractEditorData, loadContractInput } from "@/server/queries/rent";
import { isFieldHidden } from "@/lib/permissions";
import { ContractEditor } from "@/components/rent/contract-editor";

export const metadata: Metadata = { title: "Edit rental contract" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePagePermission("rent.contract", "edit");
  const { id } = await params;
  const [c, data] = await Promise.all([loadContractInput(me, id), loadContractEditorData(me, id)]);
  if (!c) notFound();
  if (c.status !== "DRAFT") redirect(`/rent/contracts/${id}`);
  return <ContractEditor data={data} initial={c.input} docNo={c.docNo} showCost={!isFieldHidden(me.permissions, "RentalContract", "margin")} />;
}
