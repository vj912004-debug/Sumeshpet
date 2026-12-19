"use client";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2, UserPlus, Users } from "lucide-react";
import type { z } from "zod";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { StatusPill } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/misc";
import { Dialog, DialogContent, Switch } from "@/components/ui/overlay";
import { Timeline } from "@/components/ui/timeline";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateTime } from "@/lib/format";
import { createUserSchema } from "@/lib/schemas/settings";
import { createUser, updateUser } from "@/server/actions/settings";

type UserRow = { id: string; name: string; email: string; phone: string | null; isActive: boolean; roleId: string | null; roleName: string; branchCode: string; lastLoginAt: string | null; createdAt: string };
type Log = { id: string; entityId: string; at: string; who: string; action: string; diff: Record<string, [unknown, unknown]> };

export function UsersView({ meId, canCreate, canEdit, users, roles, branches, logs }: {
  meId: string; canCreate: boolean; canEdit: boolean; users: UserRow[];
  roles: { id: string; name: string; key: string }[]; branches: { id: string; code: string; name: string }[]; logs: Log[];
}) {
  const { selectedId, select } = useSplitSelection();
  const params = useSearchParams();
  const [createOpen, setCreateOpen] = React.useState(params.get("new") === "1" && canCreate);
  const selected = users.find((u) => u.id === selectedId) ?? null;

  const columns = React.useMemo<ColumnDef<UserRow, unknown>[]>(() => [
    { accessorKey: "name", header: "Name", cell: ({ row }) => <span className="flex min-w-0 items-center gap-2"><Avatar name={row.original.name} className="size-6 text-[10px]" /><span className="truncate">{row.original.name}</span></span> },
    { accessorKey: "email", header: "Email", cell: ({ getValue }) => <span className="text-muted">{String(getValue())}</span> },
    { accessorKey: "roleName", header: "Role" },
    { accessorKey: "branchCode", header: "Branch", size: 90, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "isActive", header: "Status", size: 110, cell: ({ getValue }) => <StatusPill status={getValue() ? "Active" : "Inactive"} /> },
    { accessorKey: "lastLoginAt", header: "Last sign-in", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs text-muted">{getValue() ? formatDateTime(String(getValue())) : "never"}</span> },
  ], []);

  return (
    <>
      <PageHeader
        title="Users"
        description="People who can sign in, their role and default branch. Deactivating a user signs them out everywhere."
        actions={canCreate && <Button variant="primary" onClick={() => setCreateOpen(true)}><UserPlus /> New user</Button>}
      />
      <SplitView
        list={
          <DataTable
            data={users}
            columns={columns}
            getRowId={(u) => u.id}
            selectedId={selectedId}
            onSelect={(u) => select(u.id)}
            searchPlaceholder="Filter by name, email, role…"
            exportFileName="users"
            emptyState={<EmptyState icon={Users} title="No users yet" description="Create accounts for your team. Each user gets a role that decides what they can see and do." />}
          />
        }
        detailTitle={selected?.name}
        detail={selected && <UserDetail key={selected.id} user={selected} roles={roles} isMe={selected.id === meId} canEdit={canEdit} logs={logs.filter((l) => l.entityId === selected.id)} />}
      />
      <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} roles={roles} branches={branches} onCreated={(id) => select(id)} />
    </>
  );
}

function UserDetail({ user, roles, isMe, canEdit, logs }: { user: UserRow; roles: { id: string; name: string }[]; isMe: boolean; canEdit: boolean; logs: Log[] }) {
  const [pending, start] = React.useTransition();
  const run = (patch: { roleId?: string; isActive?: boolean }, msg: string) =>
    start(async () => {
      const r = await updateUser({ id: user.id, ...patch });
      if (r.ok) toast.success(msg, patch.isActive !== undefined ? { action: { label: "Undo", onClick: () => void updateUser({ id: user.id, isActive: !patch.isActive }) } } : undefined);
      else toast.error(r.error);
    });

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Avatar name={user.name} className="size-11 text-sm" />
        <div>
          <p className="font-semibold">{user.name}{isMe && <span className="ml-2 text-xs font-normal text-subtle">(you)</span>}</p>
          <p className="text-sm text-muted">{user.email}{user.phone && ` · ${user.phone}`}</p>
        </div>
        <StatusPill status={user.isActive ? "Active" : "Inactive"} className="ml-auto" />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div><dt className="text-xs text-muted">Default branch</dt><dd className="font-mono">{user.branchCode}</dd></div>
        <div><dt className="text-xs text-muted">Last sign-in</dt><dd className="font-mono">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "never"}</dd></div>
        <div><dt className="text-xs text-muted">Created</dt><dd className="font-mono">{formatDateTime(user.createdAt)}</dd></div>
      </dl>
      {canEdit && (
        <div className="space-y-4 rounded-lg border border-border p-4">
          <Field label="Role" htmlFor="role" hint={isMe ? "You cannot change your own role." : undefined}>
            <NativeSelect id="role" defaultValue={user.roleId ?? ""} disabled={pending || isMe} onChange={(e) => run({ roleId: e.target.value }, "Role updated")}>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </NativeSelect>
          </Field>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Can sign in
              <span className="block text-xs text-muted">Turning this off ends all active sessions.</span>
            </span>
            <Switch checked={user.isActive} disabled={pending || isMe} onCheckedChange={(v) => run({ isActive: v }, v ? "User activated" : "User deactivated")} aria-label="Can sign in" />
          </label>
        </div>
      )}
      <div>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-subtle">History</h3>
        {logs.length === 0 ? <p className="text-sm text-muted">No changes recorded.</p> : (
          <Timeline events={logs.map((l) => ({
            id: l.id, at: l.at, who: l.who, what: l.action === "create" ? "created this user" : l.action === "login" ? "signed in" : "changed",
            tone: l.action === "create" ? "success" : "neutral",
            detail: l.action !== "create" && Object.keys(l.diff).length > 0 ? Object.entries(l.diff).map(([k, [a, b]]) => <div key={k}><span className="font-mono">{k}</span>: {String(a)} → <b>{String(b)}</b></div>) : undefined,
          }))} />
        )}
      </div>
    </div>
  );
}

type NewUser = z.input<typeof createUserSchema>;

function CreateUserDialog({ open, onOpenChange, roles, branches, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; roles: { id: string; name: string }[]; branches: { id: string; code: string; name: string }[]; onCreated: (id: string) => void }) {
  const { register, handleSubmit, formState, setError, reset } = useForm<NewUser>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", phone: "", roleId: "", branchId: branches[0]?.id ?? "", password: "" },
  });
  const submit = handleSubmit(async (v) => {
    const r = await createUser(v);
    if (!r.ok) {
      for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as keyof NewUser, { message: m });
      toast.error(r.error);
      return;
    }
    toast.success(`${v.name} can now sign in`);
    reset();
    onOpenChange(false);
    if (r.data) onCreated(r.data.id);
  });
  const e = formState.errors;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New user" description="They sign in with this email and password; ask them to change it after first sign-in.">
        <form onSubmit={submit} onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") { ev.preventDefault(); void submit(); } }} className="grid grid-cols-2 gap-3" noValidate>
          <Field label="Full name" htmlFor="nu-name" required error={e.name?.message} className="col-span-2"><Input id="nu-name" autoFocus aria-invalid={!!e.name} {...register("name")} /></Field>
          <Field label="Email" htmlFor="nu-email" required error={e.email?.message}><Input id="nu-email" type="email" aria-invalid={!!e.email} {...register("email")} /></Field>
          <Field label="Mobile" htmlFor="nu-phone" error={e.phone?.message}><Input id="nu-phone" placeholder="98xxxxxxxx" aria-invalid={!!e.phone} {...register("phone")} /></Field>
          <Field label="Role" htmlFor="nu-role" required error={e.roleId?.message}>
            <NativeSelect id="nu-role" aria-invalid={!!e.roleId} {...register("roleId")}>
              <option value="">Select…</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Default branch" htmlFor="nu-branch">
            <NativeSelect id="nu-branch" {...register("branchId")}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Temporary password" htmlFor="nu-pw" required error={e.password?.message} className="col-span-2"><Input id="nu-pw" type="password" autoComplete="new-password" aria-invalid={!!e.password} {...register("password")} /></Field>
          <div className="col-span-2 mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto text-xs text-subtle">Ctrl+S to save</span>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={formState.isSubmitting}>{formState.isSubmitting && <Loader2 className="animate-spin" />} Create user</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
