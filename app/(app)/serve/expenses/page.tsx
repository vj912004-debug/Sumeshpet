import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadExpenses } from "@/server/queries/serve";
import { can } from "@/lib/permissions";
import { ExpenseList } from "@/components/serve/expense-view";

export const metadata: Metadata = { title: "Expense claims" };

export default async function Page() {
  const me = await requirePagePermission("serve.expense", "view");
  return <ExpenseList data={await loadExpenses(me)} canCreate={can(me.permissions, "serve.expense", "create")} />;
}
