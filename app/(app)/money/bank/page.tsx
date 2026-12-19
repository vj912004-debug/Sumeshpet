import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { bankAccounts, bankReco } from "@/server/queries/money";
import { can } from "@/lib/permissions";
import { BankView } from "@/components/money/bank-view";

export const metadata: Metadata = { title: "Bank reconciliation" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("money.bank", "view");
  const sp = await searchParams;
  const banks = (await bankAccounts(me.companyId)).filter((b) => b.kind === "BANK");
  const accountId = banks.find((b) => b.id === sp.account)?.id ?? banks[0]?.id ?? null;
  const [reco, customers] = await Promise.all([
    accountId ? bankReco(me.companyId, accountId) : null,
    prisma.customer.findMany({ where: { companyId: me.companyId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <BankView banks={banks.map((b) => ({ id: b.id, name: b.name }))} accountId={accountId} statementId={sp.statement ?? null} reco={reco} customers={customers}
      perms={{ import: can(me.permissions, "money.bank", "create"), edit: can(me.permissions, "money.bank", "edit"), receipt: can(me.permissions, "money.bank", "edit") && can(me.permissions, "money.receipt", "create") }} />
  );
}
