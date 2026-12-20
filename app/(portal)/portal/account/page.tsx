import type { Metadata } from "next";
import { requirePortalUser } from "@/server/session";
import { PortalAccount } from "@/components/portal/portal-account";

export const metadata: Metadata = { title: "Account" };

export default async function Page() {
  const p = await requirePortalUser();
  return <PortalAccount name={p.name} email={p.email} customerName={p.customerName} />;
}
