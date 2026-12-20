import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { can } from "@/lib/permissions";
import { canSeeSalary, employeeLinkOptions, listEmployees, employeeBalances } from "@/server/queries/people";
import { loadExtras } from "@/server/queries/record";
import { EmployeesView } from "@/components/people/employees-view";

export const metadata: Metadata = { title: "Employees" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("people.employee", "view");
  const { id } = await searchParams;
  const canEdit = can(me.permissions, "people.employee", "edit");
  const canCreate = can(me.permissions, "people.employee", "create");
  const [rows, links, extras, balances] = await Promise.all([
    listEmployees(me),
    canEdit || canCreate ? employeeLinkOptions(me.companyId) : { users: [], techs: [] },
    id ? loadExtras(me.companyId, "Employee", [id], 100, me.permissions) : null,
    id ? employeeBalances(me.companyId, id).catch(() => null) : null,
  ]);
  return <EmployeesView rows={rows} links={links} extras={extras} balances={balances} canEdit={canEdit} canCreate={canCreate} showPay={canSeeSalary(me)} />;
}
