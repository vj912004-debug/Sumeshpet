import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadItemLedger, loadStock } from "@/server/queries/buy";
import { can } from "@/lib/permissions";
import { StockView } from "@/components/buy/stock-view";

export const metadata: Metadata = { title: "Stock" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requirePagePermission("buy.stock", "view");
  const { id, tab } = await searchParams;
  const [data, ledger] = await Promise.all([loadStock(me), id && (!tab || tab === "balances") ? loadItemLedger(me, id) : null]);
  const p = me.permissions;
  return <StockView data={data} ledger={ledger} perms={{ create: can(p, "buy.stock", "create"), edit: can(p, "buy.stock", "edit"), approve: can(p, "buy.stock", "approve"), cancel: can(p, "buy.stock", "cancel") }} />;
}
