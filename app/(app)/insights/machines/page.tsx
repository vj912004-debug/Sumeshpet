import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { machineHistory } from "@/server/queries/insights";
import { MachineHistoryView } from "@/components/insights/machine-history-view";

export const metadata: Metadata = { title: "Machine history" };

export default async function Page({ searchParams }: { searchParams: Promise<{ serial?: string }> }) {
  const me = await requirePagePermission("insights.reports", "view");
  const { serial } = await searchParams;
  const data = serial ? await machineHistory(me.companyId, serial) : null;
  return <MachineHistoryView serial={serial ?? ""} data={data} />;
}
