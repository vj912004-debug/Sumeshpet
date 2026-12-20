import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { can } from "@/lib/permissions";
import { todayIst } from "@/lib/dates";
import { attendanceMonth, listLeaves, activeEmployeeOptions } from "@/server/queries/people";
import { AttendanceView } from "@/components/people/attendance-view";

export const metadata: Metadata = { title: "Attendance & leave" };

export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string; dept?: string; tab?: string }> }) {
  const me = await requirePagePermission("people.attendance", "view");
  const sp = await searchParams;
  const period = sp.period && /^\d{4}-\d{2}$/.test(sp.period) ? sp.period : todayIst().slice(0, 7);
  const [month, leaves, employees] = await Promise.all([attendanceMonth(me.companyId, period, sp.dept || undefined), listLeaves(me), activeEmployeeOptions(me.companyId)]);
  return (
    <AttendanceView month={month} leaves={leaves} employees={employees} dept={sp.dept ?? ""} tab={sp.tab ?? "month"}
      perms={{ edit: can(me.permissions, "people.attendance", "edit"), create: can(me.permissions, "people.attendance", "create"), approve: can(me.permissions, "people.attendance", "approve") }} />
  );
}
