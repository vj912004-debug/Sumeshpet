import type { Metadata } from "next";
import { requirePortalUser } from "@/server/session";
import { prisma } from "@/server/db";
import { PortalShell } from "@/components/portal/portal-shell";

export const metadata: Metadata = { title: { default: "Customer portal", template: "%s · Customer portal" }, robots: { index: false } };

/** Customer portal: its own simple shell; no office navigation, search or data. */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const p = await requirePortalUser();
  const company = await prisma.company.findUnique({ where: { id: p.companyId }, select: { legalName: true, tradeName: true, phone: true, email: true } });
  return <PortalShell userName={p.name} customerName={p.customerName} company={{ name: company?.tradeName ?? company?.legalName ?? "", phone: company?.phone ?? null, email: company?.email ?? null }}>{children}</PortalShell>;
}
