import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { cockpit } from "@/server/queries/insights";
import { CockpitView } from "@/components/insights/cockpit-view";

export const metadata: Metadata = { title: "Owner cockpit" };

export default async function Page() {
  const me = await requirePagePermission("insights.cockpit", "view");
  const data = await cockpit(me.companyId);
  return <CockpitView data={data} />;
}
