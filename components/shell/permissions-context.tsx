"use client";
import { createContext, useContext, useMemo } from "react";
import { can, isFieldHidden, type Action, type PermissionSet } from "@/lib/permissions";

type Serialised = { roleKey: string; grants: string[]; hidden: string[] };
const Ctx = createContext<PermissionSet | null>(null);

export function PermissionsProvider({ value, children }: { value: Serialised; children: React.ReactNode }) {
  const set = useMemo<PermissionSet>(() => ({ roleKey: value.roleKey, grants: new Set(value.grants), hidden: new Set(value.hidden) }), [value]);
  return <Ctx.Provider value={set}>{children}</Ctx.Provider>;
}

/** Client-side checks are for UX only; the server re-checks every request. */
export function usePermissions() {
  const p = useContext(Ctx);
  return {
    can: (module: string, action: Action = "view") => can(p, module, action),
    hidden: (entity: string, field: string) => isFieldHidden(p, entity, field),
  };
}
