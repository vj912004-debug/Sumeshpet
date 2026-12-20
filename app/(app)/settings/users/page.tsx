import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { UsersView } from "./users-view";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const me = await requirePagePermission("settings.users", "view");
  const [users, roles, branches, logs] = await Promise.all([
    prisma.user.findMany({ where: { companyId: me.companyId, customerId: null }, include: { role: true, branch: true }, orderBy: { name: "asc" } }),
    prisma.role.findMany({ where: { companyId: me.companyId, isActive: true }, orderBy: { name: "asc" } }),
    prisma.branch.findMany({ where: { companyId: me.companyId, isActive: true } }),
    prisma.auditLog.findMany({ where: { companyId: me.companyId, entity: "User" }, orderBy: { createdAt: "desc" }, take: 300 }),
  ]);
  return (
    <UsersView
      meId={me.id}
      canCreate={can(me.permissions, "settings.users", "create")}
      canEdit={can(me.permissions, "settings.users", "edit")}
      users={users.map((u) => ({
        id: u.id, name: u.name, email: u.email, phone: u.phone, isActive: u.isActive,
        roleId: u.roleId, roleName: u.role?.name ?? "—", branchCode: u.branch?.code ?? "—",
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null, createdAt: u.createdAt.toISOString(),
      }))}
      roles={roles.map((r) => ({ id: r.id, name: r.name, key: r.key }))}
      branches={branches.map((b) => ({ id: b.id, code: b.code, name: b.name }))}
      logs={logs.map((l) => ({ id: l.id, entityId: l.entityId, at: l.createdAt.toISOString(), who: l.userName ?? "System", action: l.action, diff: (l.diff ?? {}) as Record<string, [unknown, unknown]> }))}
    />
  );
}
