import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/server/session";
import { can } from "@/lib/permissions";
import { canSeeSalary, listPayrollRuns, payrollRun } from "@/server/queries/people";
import { bankAccounts } from "@/server/queries/money";
import { loadExtras } from "@/server/queries/record";
import { PayrollView } from "@/components/people/payroll-view";

export const metadata: Metadata = { title: "Payroll" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("people.payroll", "view");
  if (!canSeeSalary(me)) redirect("/no-access?m=people.payroll");
  const { id } = await searchParams;
  const [runs, run, banks, extras] = await Promise.all([
    listPayrollRuns(me.companyId),
    id ? payrollRun(me.companyId, id) : null,
    bankAccounts(me.companyId),
    id ? loadExtras(me.companyId, "PayrollRun", [id], 100, me.permissions) : null,
  ]);
  const p = (a: "create" | "edit" | "approve" | "cancel" | "export") => can(me.permissions, "people.payroll", a);
  return <PayrollView runs={runs} run={run} extras={extras} banks={banks.map((b) => ({ value: b.id, label: b.name }))} perms={{ create: p("create"), edit: p("edit"), approve: p("approve"), cancel: p("cancel"), export: p("export") }} />;
}
