import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadSimpleMaster } from "@/server/queries/simple-masters";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/shell/split-view";
import { SIMPLE_MASTERS, type SimpleMasterKey } from "@/lib/simple-masters";
import { MastersTabs } from "./masters-tabs";

export const metadata: Metadata = { title: "Masters & GST rates" };
const KEYS: SimpleMasterKey[] = ["taxRate", "uom", "priceList", "terms", "location", "oilTestParameter"];

export default async function MastersPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await requirePagePermission("settings.masters", "view");
  const { tab } = await searchParams;
  const data = await Promise.all(KEYS.map((k) => loadSimpleMaster(me.companyId, k)));
  return (
    <>
      <PageHeader title="Masters & GST rates" description="Small lists used everywhere: GST rates, units, price lists, terms templates, stock locations and oil test limits." />
      <MastersTabs tab={KEYS.includes(tab as SimpleMasterKey) ? (tab as SimpleMasterKey) : "taxRate"} canEdit={can(me.permissions, "settings.masters", "edit")}
        tabs={KEYS.map((k, i) => ({ key: k, title: SIMPLE_MASTERS[k].title, rows: data[i]! }))} />
    </>
  );
}
