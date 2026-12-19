import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadBilling } from "@/server/queries/rent";
import { BillingView } from "@/components/rent/billing-view";

export const metadata: Metadata = { title: "Rental invoicing" };

export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const me = await requirePagePermission("rent.billing", "view");
  const { period } = await searchParams;
  return <BillingView data={await loadBilling(me, period)} />;
}
