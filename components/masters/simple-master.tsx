"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Database, Loader2, Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Dialog, DialogContent, Switch } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/empty-state";
import { SIMPLE_MASTERS, type SimpleMasterKey } from "@/lib/simple-masters";
import { formatINR } from "@/lib/format";
import { saveSimpleMaster, toggleSimpleMaster } from "@/server/actions/masters";
import type { SimpleRow } from "@/server/queries/simple-masters";

/** One generic list + dialog editor for small config-driven masters. */
export function SimpleMasterTable({ masterKey, rows, canEdit }: { masterKey: SimpleMasterKey; rows: SimpleRow[]; canEdit: boolean }) {
  const def = SIMPLE_MASTERS[masterKey];
  const router = useRouter();
  const [editing, setEditing] = React.useState<SimpleRow | "new" | null>(null);
  const optionLabel = (name: string, v: unknown) => {
    const f = def.fields.find((x) => x.name === name);
    return f && f.type === "select" ? (f.options.find((o) => o.value === v)?.label ?? String(v ?? "")) : String(v ?? "");
  };
  const columns = React.useMemo<ColumnDef<SimpleRow, unknown>[]>(() => [
    ...def.columns.map((c): ColumnDef<SimpleRow, unknown> => ({
      accessorKey: c.key, header: c.label,
      cell: ({ getValue }) => {
        const v = getValue();
        if (c.format === "bool") return v ? <Badge tone="info">Yes</Badge> : <span className="text-subtle">—</span>;
        if (c.format === "pct") return <span className="font-mono">{Number(v)}%</span>;
        if (c.format === "inr") return <span className="font-mono">{formatINR(String(v))}</span>;
        if (c.format === "options") return optionLabel(c.key, v);
        return <span className={c.mono ? "font-mono text-xs" : ""}>{String(v ?? "")}</span>;
      },
    })),
    { accessorKey: "isActive", header: "Status", size: 100, cell: ({ getValue }) => <StatusPill status={getValue() ? "Active" : "Inactive"} /> },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [masterKey]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-muted">{def.description}</p>
        {canEdit && <Button size="sm" variant="primary" onClick={() => setEditing("new")}><Plus /> Add</Button>}
      </div>
      <DataTable data={rows} columns={columns} getRowId={(r) => r.id} onSelect={(r) => canEdit && setEditing(r)} searchPlaceholder={`Filter ${def.title.toLowerCase()}…`} exportFileName={masterKey}
        emptyState={<EmptyState icon={Database} title={`No ${def.title.toLowerCase()} yet`} description={def.description} />} />
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent title={editing === "new" ? `Add · ${def.title}` : `Edit · ${def.title}`}>
          {editing !== null && <SimpleForm key={editing === "new" ? "new" : editing.id} masterKey={masterKey} row={editing === "new" ? null : editing} onDone={() => { setEditing(null); router.refresh(); }} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SimpleForm({ masterKey, row, onDone }: { masterKey: SimpleMasterKey; row: SimpleRow | null; onDone: () => void }) {
  const def = SIMPLE_MASTERS[masterKey];
  const [values, setValues] = React.useState<Record<string, unknown>>(() => {
    const v: Record<string, unknown> = {};
    for (const f of def.fields) v[f.name] = row?.[f.name] ?? (f.type === "switch" ? false : f.type === "select" ? f.options[0]?.value : "");
    return v;
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));
  const submit = async (ev?: React.FormEvent) => {
    ev?.preventDefault();
    setBusy(true);
    const r = await saveSimpleMaster(masterKey, { ...values, id: row?.id });
    setBusy(false);
    if (!r.ok) { setErrors(r.fieldErrors ?? {}); toast.error(r.error); return; }
    toast.success("Saved");
    onDone();
  };
  return (
    <form onSubmit={submit} onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") { ev.preventDefault(); void submit(); } }} className="space-y-3" noValidate>
      {def.fields.map((f, i) => {
        const id = `sm-${f.name}`;
        if (f.type === "switch") return (
          <label key={f.name} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
            <span>{f.label}{f.hint && <span className="block text-xs text-muted">{f.hint}</span>}</span>
            <Switch checked={!!values[f.name]} onCheckedChange={(v) => set(f.name, v)} aria-label={f.label} />
          </label>
        );
        return (
          <Field key={f.name} label={f.label} htmlFor={id} required={"required" in f && f.required} error={errors[f.name]} hint={"hint" in f ? f.hint : undefined}>
            {f.type === "select" ? (
              <NativeSelect id={id} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)}>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect>
            ) : f.type === "textarea" ? (
              <Textarea id={id} rows={5} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} />
            ) : (
              <Input id={id} autoFocus={i === 0} inputMode={f.type === "number" ? "decimal" : undefined} className={f.mono || f.type === "number" ? "font-mono" : ""} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} />
            )}
          </Field>
        );
      })}
      <div className="flex items-center gap-2 pt-2">
        {row && <label className="mr-auto flex items-center gap-2 text-sm text-muted"><Switch checked={row.isActive} aria-label="Active" onCheckedChange={async (v) => { const r = await toggleSimpleMaster(masterKey, row.id, v); if (r.ok) onDone(); else toast.error(r.error); }} /> Active</label>}
        <Button type="button" variant="ghost" className={row ? "" : "ml-auto"} onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button>
      </div>
    </form>
  );
}
