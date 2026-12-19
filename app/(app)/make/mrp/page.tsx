import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadMrp } from "@/server/queries/make";
import { MrpView } from "@/components/make/mrp-view";

export const metadata: Metadata = { title: "MRP / shortages" };
export const dynamic = "force-dynamic";
export default async function Page() {
  const me = await requirePagePermission("make.mrp", "view");
  return <MrpView data={await loadMrp(me)} />;
}
