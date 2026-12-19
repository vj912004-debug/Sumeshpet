import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadBoms } from "@/server/queries/make";
import { can } from "@/lib/permissions";
import { BomView } from "@/components/make/bom-view";

export const metadata: Metadata = { title: "BOMs" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("make.bom", "view");
  const { id, used } = await searchParams;
  return <BomView data={await loadBoms(me, id, used)} canEdit={can(me.permissions, "make.bom", "edit")} />;
}
