import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { loadExtras } from "@/server/queries/record";
import { PortalUsersView } from "./portal-users-view";

export const metadata: Metadata = { title: "Customer portal" };

export default async function PortalSettingsPage() {
  const me = await requirePagePermission("settings.portal", "view");
  const [users, customers] = await Promise.all([
    prisma.user.findMany({ where: { companyId: me.companyId, customerId: { not: null } }, orderBy: { name: "asc" } }),
    prisma.customer.findMany({ where: { companyId: me.companyId, isActive: true }, select: { id: true, name: true, code: true, email: true, phone: true }, orderBy: { name: "asc" } }),
  ]);
  const custById = new Map(customers.map((c) => [c.id, c]));
  const missing = users.filter((u) => u.customerId && !custById.has(u.customerId)).map((u) => u.customerId!);
  if (missing.length) for (const c of await prisma.customer.findMany({ where: { id: { in: missing } }, select: { id: true, name: true, code: true, email: true, phone: true } })) custById.set(c.id, c);
  const extras = await loadExtras(me.companyId, "PortalUser", users.map((u) => u.id));
  return (
    <PortalUsersView
      canCreate={can(me.permissions, "settings.portal", "create")}
      canEdit={can(me.permissions, "settings.portal", "edit")}
      rows={users.map((u) => ({
        id: u.id, name: u.name, email: u.email, phone: u.phone, isActive: u.isActive,
        customer: custById.get(u.customerId!)?.name ?? "—", customerCode: custById.get(u.customerId!)?.code ?? "",
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null, createdAt: u.createdAt.toISOString(),
      }))}
      customers={customers.map((c) => ({ value: c.id, label: c.name, hint: c.code, email: c.email ?? "", phone: c.phone ?? "" }))}
      logs={extras.logs}
    />
  );
}
