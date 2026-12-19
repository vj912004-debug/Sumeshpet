"use client";
import * as React from "react";
import { toast } from "sonner";
import { EyeOff, ShieldCheck } from "lucide-react";
import { NAV } from "@/lib/nav";
import { ACTIONS, OWNER_ROLE, type Action } from "@/lib/permissions";
import { togglePermission, toggleHiddenField } from "@/server/actions/settings";
import { PageHeader } from "@/components/shell/split-view";
import { Checkbox, Switch } from "@/components/ui/overlay";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type RoleRow = { id: string; key: string; name: string; description: string; users: number; grants: string[]; hidden: string[] };

/** Sensitive fields that can be hidden per role (enforced in UI and API). */
const SENSITIVE_FIELDS = [
  { entity: "Item", field: "standardCost", label: "Item standard cost" },
  { entity: "Item", field: "lastPurchaseRate", label: "Item last purchase rate" },
  { entity: "QuotationLine", field: "unitCost", label: "Quote line cost" },
  { entity: "QuotationLine", field: "marginPct", label: "Quote margin %" },
  { entity: "SalesOrder", field: "estimatedMargin", label: "Sales order margin" },
];

export function RolesView({ roles, canEdit }: { roles: RoleRow[]; canEdit: boolean }) {
  const [activeId, setActiveId] = React.useState(roles[0]?.id);
  const [optimistic, setOptimistic] = React.useState<Record<string, { grants: Set<string>; hidden: Set<string> }>>({});
  const role = roles.find((r) => r.id === activeId);
  if (!role) return null;
  const isOwner = role.key === OWNER_ROLE;
  const state = optimistic[role.id] ?? { grants: new Set(role.grants), hidden: new Set(role.hidden) };
  const editable = canEdit && !isOwner;

  const setGrant = async (module: string, action: Action, allowed: boolean) => {
    const next = new Set(state.grants);
    if (allowed) next.add(`${module}:${action}`);
    else next.delete(`${module}:${action}`);
    setOptimistic((o) => ({ ...o, [role.id]: { ...state, grants: next } }));
    const r = await togglePermission({ roleId: role.id, module, action, allowed });
    if (!r.ok) {
      toast.error(r.error);
      setOptimistic((o) => ({ ...o, [role.id]: state }));
    }
  };
  const setHidden = async (entity: string, field: string, hidden: boolean) => {
    const next = new Set(state.hidden);
    if (hidden) next.add(`${entity}.${field}`);
    else next.delete(`${entity}.${field}`);
    setOptimistic((o) => ({ ...o, [role.id]: { ...state, hidden: next } }));
    const r = await toggleHiddenField({ roleId: role.id, entity, field, hidden });
    if (!r.ok) {
      toast.error(r.error);
      setOptimistic((o) => ({ ...o, [role.id]: state }));
    }
  };

  return (
    <>
      <PageHeader title="Roles & permissions" description="What each role can view, create, edit, approve, cancel and export, plus which sensitive fields are hidden. Checked again on the server for every request." />
      <div className="grid min-h-0 gap-4 lg:grid-cols-[240px_1fr]">
        <nav aria-label="Roles" className="flex flex-col gap-0.5">
          {roles.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setActiveId(r.id)}
              className={cn("flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2", r.id === activeId && "bg-accent-soft font-medium text-accent-text")}
            >
              {r.name}
              <span className="font-mono text-xs text-subtle">{r.users}</span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-border bg-surface p-4">
            <ShieldCheck className="mt-0.5 size-5 text-accent-text" />
            <div>
              <p className="font-semibold">{role.name}</p>
              <p className="text-sm text-muted">{role.description}</p>
              {isOwner && <Badge tone="attention" className="mt-2">Owner always has full access</Badge>}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Module</th>
                  {ACTIONS.map((a) => <th key={a} className="w-20 px-2 py-2 text-center font-medium capitalize">{a}</th>)}
                </tr>
              </thead>
              <tbody>
                {NAV.filter((g) => g.key !== "home").map((g) => (
                  <React.Fragment key={g.key}>
                    <tr className="border-t border-border bg-surface-2/50"><td colSpan={ACTIONS.length + 1} className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">{g.label}</td></tr>
                    {g.items.filter((i) => i.module !== "home").map((i) => (
                      <tr key={i.href} className="border-t border-border hover:bg-surface-2/60">
                        <td className="px-3 py-1.5">{i.label}{i.phase > 0 && <span className="ml-2 text-[11px] text-subtle">P{i.phase}</span>}</td>
                        {ACTIONS.map((a) => (
                          <td key={a} className="px-2 py-1.5 text-center">
                            <Checkbox
                              className="mx-auto"
                              aria-label={`${i.label}: ${a}`}
                              checked={isOwner || state.grants.has(`${i.module}:${a}`)}
                              disabled={!editable}
                              onCheckedChange={(v) => setGrant(i.module, a, Boolean(v))}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-border bg-surface p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><EyeOff className="size-4 text-muted" /> Hidden fields</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {SENSITIVE_FIELDS.map((f) => (
                <label key={`${f.entity}.${f.field}`} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                  <span>{f.label}<span className="block font-mono text-[11px] text-subtle">{f.entity}.{f.field}</span></span>
                  <Switch checked={!isOwner && state.hidden.has(`${f.entity}.${f.field}`)} disabled={!editable} onCheckedChange={(v) => setHidden(f.entity, f.field, v)} aria-label={`Hide ${f.label}`} />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
