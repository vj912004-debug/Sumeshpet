"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { GitCommitVertical, Layers, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { SectionTitle } from "@/components/records/record-extras";
import { PRODUCTION_STAGES, WO_STATUS_LABEL } from "@/lib/make";
import { formatDate, formatDateTime } from "@/lib/format";
import { saveBomAction } from "@/server/actions/make";
import type { BomData } from "@/server/queries/make";

type Bom = BomData["boms"][number];

export function BomView({ data, canEdit }: { data: BomData; canEdit: boolean }) {
  const { selectedId, select } = useSplitSelection();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [edit, setEdit] = React.useState<Bom | "new" | null>(null);
  const sel = data.boms.find((b) => b.id === selectedId);
  const columns = React.useMemo<ColumnDef<Bom, unknown>[]>(() => [
    { accessorKey: "itemCode", header: "Code", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "name", header: "Machine / sub-assembly", cell: ({ row }) => <span className="truncate">{row.original.name}{row.original.isSubAssembly && <Badge tone="info" className="ml-2">Sub-assembly</Badge>}</span> },
    { accessorKey: "lineCount", header: "Parts", size: 70, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "labourHours", header: "Labour h", size: 90, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{Number(getValue())}</span> },
    ...(data.hideCost ? [] : [{ accessorKey: "materialCost", header: "Std material", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue() ?? 0)} /> } as ColumnDef<Bom, unknown>]),
    { accessorKey: "version", header: "Version", size: 80, cell: ({ getValue }) => <span className="font-mono text-xs">v{String(getValue())}</span> },
  ], [data.hideCost]);
  const setUsed = (id: string) => { const n = new URLSearchParams(params.toString()); if (id) n.set("used", id); else n.delete("used"); router.replace(`${pathname}?${n}`, { scroll: false }); };

  return (
    <>
      <PageHeader title="BOMs" description="Bill of materials per machine. A component with its own BOM is a sub-assembly and is exploded into work orders. Every change after creation is an ECN with a reason." actions={canEdit ? <Button variant="primary" onClick={() => setEdit("new")}><Plus /> New BOM</Button> : undefined} />
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
        <Search className="size-4 text-muted" /> <span className="text-muted">Where used:</span>
        <Combobox aria-label="Where used item" className="h-8 w-80" value={data.used?.itemId ?? ""} onChange={setUsed} options={data.items.map((i) => ({ value: i.id, label: `${i.code} · ${i.name}` }))} placeholder="Pick a component" />
        {data.used && (
          <span className="flex flex-wrap items-center gap-1.5">
            {data.used.boms.length === 0 && data.used.workOrders.length === 0 && <span className="text-muted">Not used in any BOM or open work order.</span>}
            {data.used.boms.map((b) => <button key={b.bomId} type="button" onClick={() => select(b.bomId)} className="cursor-pointer"><Badge tone="info">{b.itemCode} × {Number(b.qty)}{b.asAlternate && " (alt)"}</Badge></button>)}
            {data.used.workOrders.map((w) => <Link key={w.id} href={`/make/work-orders/${w.id}`}><Badge>{w.docNo} · {Number(w.required)}</Badge></Link>)}
            <Button size="sm" variant="ghost" onClick={() => setUsed("")}>Clear</Button>
          </span>
        )}
      </div>
      <SplitView
        list={<DataTable data={data.boms} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by code or name…" exportFileName="boms"
          emptyState={<EmptyState icon={Layers} title="No BOMs yet" description="Create a BOM for each machine model so work orders know what to issue." actions={canEdit ? <Button variant="primary" onClick={() => setEdit("new")}><Plus /> New BOM</Button> : undefined} />} />}
        detailTitle={sel && <span><span className="font-mono">{sel.itemCode}</span> · v{sel.version}</span>}
        detail={sel ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2">
              <div><p className="font-medium">{sel.name}</p><p className="text-xs text-muted">{Number(sel.labourHours)} labour hours per unit · updated {formatDate(sel.updatedAt)}</p>{sel.notes && <p className="mt-1 text-sm text-muted">{sel.notes}</p>}</div>
              {canEdit && <Button size="sm" variant="outline" className="ml-auto" onClick={() => setEdit(sel)}><Pencil /> {sel.changes.length || sel.version > 1 ? "Raise ECN" : "Edit"}</Button>}
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="py-1">Component</th><th className="py-1">Stage</th><th className="py-1 text-right">Qty</th>{!data.hideCost && <th className="py-1 text-right">Std rate</th>}</tr></thead>
              <tbody>
                {sel.lines.map((l) => {
                  const sub = data.boms.find((b) => b.itemId === l.itemId);
                  return (
                    <tr key={l.id} className="border-t border-border align-top">
                      <td className="py-1.5">{sub ? <button type="button" className="cursor-pointer text-left text-info hover:underline" onClick={() => select(sub.id)}>{l.name}</button> : l.name}{l.hasBom && <Badge tone="info" className="ml-1.5">Sub-assembly</Badge>}<span className="block font-mono text-xs text-muted">{l.code}{l.altItemIds.length > 0 && ` · ${l.altItemIds.length} alternate(s)`}</span></td>
                      <td className="py-1.5 text-xs text-muted">{PRODUCTION_STAGES.find((s) => s.stage === l.stage)?.label.split(" (")[0] ?? "—"}</td>
                      <td className="py-1.5 text-right font-mono">{Number(l.qty)} <span className="text-xs text-muted">{l.uomCode}</span></td>
                      {!data.hideCost && <td className="py-1.5 text-right"><Amount value={l.stdRate ?? "0"} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data.selectedUsedIn && (data.selectedUsedIn.boms.length > 0 || data.selectedUsedIn.workOrders.length > 0) && (
              <div>
                <SectionTitle>Where used</SectionTitle>
                <div className="flex flex-wrap gap-1.5">
                  {data.selectedUsedIn.boms.map((b) => <button key={b.bomId} type="button" onClick={() => select(b.bomId)} className="cursor-pointer"><Badge tone="info">{b.itemCode} × {Number(b.qty)}</Badge></button>)}
                  {data.selectedUsedIn.workOrders.map((w) => <Link key={w.id} href={`/make/work-orders/${w.id}`}><Badge>{w.docNo} · {WO_STATUS_LABEL[w.status]}</Badge></Link>)}
                </div>
              </div>
            )}
            <div>
              <SectionTitle>Engineering changes</SectionTitle>
              {sel.changes.length === 0 ? <p className="text-sm text-muted">No changes since v1.</p> : (
                <ol className="space-y-3">
                  {sel.changes.map((c) => (
                    <li key={c.id} className="flex gap-2 text-sm">
                      <GitCommitVertical className="mt-0.5 size-4 shrink-0 text-muted" />
                      <div className="min-w-0">
                        <p><span className="font-mono text-xs">{c.ecnNo}</span> <StatusPill status={`v${c.version}`} /> <span className="text-xs text-muted">{c.by} · {formatDateTime(c.at)}</span></p>
                        <p className="text-muted">{c.reason}</p>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {c.changes.map((x, i) => <li key={i}><Badge tone={x.kind === "ADDED" ? "success" : x.kind === "REMOVED" ? "danger" : "attention"}>{x.kind.toLowerCase()}</Badge> {x.item}{x.from && <> <span className="font-mono text-muted line-through">{x.from}</span></>}{x.to && <> → <span className="font-mono">{x.to}</span></>}</li>)}
                        </ul>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        ) : null}
      />
      <BomEditor key={edit === "new" ? "new" : edit?.id ?? "none"} bom={edit} onClose={() => setEdit(null)} data={data} />
    </>
  );
}

function BomEditor({ bom, onClose, data }: { bom: Bom | "new" | null; onClose: () => void; data: BomData }) {
  const router = useRouter();
  const existing = bom && bom !== "new" ? bom : null;
  const [v, setV] = React.useState(() => ({
    itemId: existing?.itemId ?? "", name: existing?.name ?? "", labourHours: existing?.labourHours ?? "0", notes: existing?.notes ?? "", reason: "",
    lines: existing?.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, stage: l.stage })) ?? [{ itemId: "", qty: "1", stage: "" }],
  }));
  const [busy, setBusy] = React.useState(false);
  if (!bom) return null;
  const targets = data.items.filter((i) => i.type === "FINISHED" || i.type === "BOUGHT_OUT" || i.type === "SPARE" || i.isConfigurable);
  const save = async () => {
    setBusy(true);
    const r = await saveBomAction({ itemId: v.itemId, name: v.name, labourHours: v.labourHours, notes: v.notes, reason: v.reason, lines: v.lines.filter((l) => l.itemId).map((l) => ({ itemId: l.itemId, qty: l.qty, stage: l.stage || null })) });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(existing ? "BOM saved" : "BOM created");
    onClose();
    router.refresh();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={existing ? `Change ${existing.itemCode} (v${existing.version})` : "New BOM"} description={existing ? "A change to components, quantities or labour bumps the version and records an ECN. Draft work orders keep their copy until reloaded." : "Components per one unit."} className="max-w-3xl">
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Machine / sub-assembly" required className="col-span-2"><Combobox aria-label="BOM item" disabled={!!existing} value={v.itemId} onChange={(x) => setV({ ...v, itemId: x, name: v.name || data.items.find((i) => i.id === x)?.name || "" })} options={targets.map((i) => ({ value: i.id, label: `${i.code} · ${i.name}` }))} /></Field>
            <Field label="Labour hours / unit" htmlFor="be-h"><Input id="be-h" className="text-right font-mono" value={v.labourHours} onChange={(e) => setV({ ...v, labourHours: e.target.value })} /></Field>
          </div>
          <div className="max-h-80 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface text-left text-xs text-muted"><tr><th className="py-1">Component</th><th className="w-44 py-1">Stage</th><th className="w-24 py-1 text-right">Qty</th><th className="w-8" /></tr></thead>
              <tbody>
                {v.lines.map((l, i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="py-1.5 pr-2"><Combobox aria-label={`Component ${i + 1}`} className="h-8" value={l.itemId} onChange={(x) => setV({ ...v, lines: v.lines.map((y, j) => (j === i ? { ...y, itemId: x } : y)) })} options={data.items.filter((x) => x.id !== v.itemId).map((x) => ({ value: x.id, label: `${x.code} · ${x.name}`, hint: x.uomCode }))} /></td>
                    <td className="py-1.5 pr-2"><NativeSelect aria-label={`Stage ${i + 1}`} className="h-8" value={l.stage} onChange={(e) => setV({ ...v, lines: v.lines.map((y, j) => (j === i ? { ...y, stage: e.target.value } : y)) })}><option value="">—</option>{PRODUCTION_STAGES.map((s) => <option key={s.stage} value={s.stage}>{s.label.split(" (")[0]}</option>)}</NativeSelect></td>
                    <td className="py-1.5"><Input aria-label={`Quantity ${i + 1}`} className="h-8 text-right font-mono" value={l.qty} onChange={(e) => setV({ ...v, lines: v.lines.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)) })} /></td>
                    <td>{v.lines.length > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Remove component ${i + 1}`} onClick={() => setV({ ...v, lines: v.lines.filter((_, j) => j !== i) })}><Trash2 /></Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setV({ ...v, lines: [...v.lines, { itemId: "", qty: "1", stage: "" }] })}><Plus /> Add component</Button>
          {existing && <Field label="Reason for change (ECN)" htmlFor="be-r" required hint="Required when components, quantities or labour change."><Textarea id="be-r" rows={2} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>}
          <Field label="Notes" htmlFor="be-n"><Input id="be-n" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !v.itemId} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />} Save</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

