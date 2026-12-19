import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { accountsList, dayBook, ledgerStatement, profitAndLoss, trialBalance } from "@/server/queries/money";
import { can } from "@/lib/permissions";
import { todayIst } from "@/lib/dates";
import { LedgersView } from "@/components/money/ledgers-view";

export const metadata: Metadata = { title: "Ledgers & journals" };
export const dynamic = "force-dynamic";

const TABS = ["tb", "ledger", "daybook", "pl", "journal"] as const;
type Tab = (typeof TABS)[number];
const isDate = (s: string | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("money.ledger", "view");
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "tb";
  const today = todayIst();
  const fyStart = `${Number(today.slice(5, 7)) >= 4 ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1}-04-01`;
  const from = isDate(sp.from) ? sp.from! : tab === "daybook" || tab === "journal" ? `${today.slice(0, 7)}-01` : fyStart;
  const to = isDate(sp.to) ? sp.to! : today;
  const asOf = isDate(sp.asOf) ? sp.asOf! : today;

  const [accounts, customers, vendors] = await Promise.all([
    accountsList(me.companyId),
    prisma.customer.findMany({ where: { companyId: me.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.vendor.findMany({ where: { companyId: me.companyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const parties = [...customers.map((c) => ({ ...c, type: "CUSTOMER" as const })), ...vendors.map((v) => ({ ...v, type: "VENDOR" as const }))];
  const partyId = sp.party && parties.some((x) => x.id === sp.party) ? sp.party : null;
  // a party statement runs on its control account
  const party = partyId ? parties.find((x) => x.id === partyId)! : null;
  const accountId = party ? (accounts.find((a) => a.kind === (party.type === "CUSTOMER" ? "DEBTORS" : "CREDITORS"))?.id ?? null) : (sp.account ?? null);

  const [tb, ledger, daybook, pl] = await Promise.all([
    tab === "tb" ? trialBalance(me.companyId, asOf) : null,
    tab === "ledger" && accountId ? ledgerStatement(me.companyId, accountId, from, to, partyId) : null,
    tab === "daybook" || tab === "journal" ? dayBook(me.companyId, from, to) : null,
    tab === "pl" ? profitAndLoss(me.companyId, from, to) : null,
  ]);
  const ledgerTitled = ledger && party ? { ...ledger, account: { ...ledger.account, name: `${party.name} — ${ledger.account.name}` } } : ledger;
  return (
    <LedgersView tab={tab} from={from} to={to} asOf={asOf} accountId={party ? null : accountId} partyId={partyId} accounts={accounts} parties={parties}
      tb={tb} ledger={ledgerTitled} daybook={daybook} pl={pl}
      perms={{ journal: can(me.permissions, "money.ledger", "create"), cancel: can(me.permissions, "money.ledger", "cancel") }} />
  );
}
