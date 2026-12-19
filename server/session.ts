import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { prisma } from "./db";
import { can, type Action, type PermissionSet } from "@/lib/permissions";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  companyId: string;
  branchId: string | null;
  roleKey: string;
  roleName: string;
  theme: string;
  density: string;
  permissions: PermissionSet;
};

/** Load the signed-in user with role, grants and hidden fields. Cached per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: { role: { include: { permissions: true, hiddenFields: true } } },
  });
  if (!user || !user.isActive || !user.companyId) return null;
  const role = user.role;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    companyId: user.companyId,
    branchId: user.branchId,
    roleKey: role?.key ?? "none",
    roleName: role?.name ?? "No role",
    theme: user.theme,
    density: user.density,
    permissions: {
      roleKey: role?.key ?? "none",
      grants: new Set(role?.permissions.map((p) => `${p.module}:${p.action}`) ?? []),
      hidden: new Set(role?.hiddenFields.map((h) => `${h.entity}.${h.field}`) ?? []),
    },
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export class ForbiddenError extends Error {
  constructor(module: string, action: string) {
    super(`You do not have permission to ${action} ${module}.`);
    this.name = "ForbiddenError";
  }
}

/** Server-side permission gate. Use in every server action and route handler. */
export async function requirePermission(module: string, action: Action = "view"): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user.permissions, module, action)) throw new ForbiddenError(module, action);
  return user;
}

/** Client-safe snapshot of permissions (Sets are not serialisable). */
export function serialisePermissions(p: PermissionSet) {
  return { roleKey: p.roleKey, grants: [...p.grants], hidden: [...p.hidden] };
}

/** Page guard: like requirePermission, but sends the user to a friendly "No access" page. */
export async function requirePagePermission(module: string, action: Action = "view"): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user.permissions, module, action)) redirect(`/no-access?m=${encodeURIComponent(module)}`);
  return user;
}
