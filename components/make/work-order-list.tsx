"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Factory, GitBranch, Loader2, Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { WO_STATUS_LABEL } from "@/lib/make";
import { formatDate } from "@/lib/format";
import { saveWorkOrderAction, workOrdersFromSoAction } from "@/server/actions/make";
import type { WorkOrderListData } from "@/server/queries/make";
import { cn } from "@/lib/utils";

type Row = WorkOrderListData["rows"][number];
const FILTERS: { key: string; label: string; match: (r: Row) => boolean }[] = [
  { key: "open", label: "Open", match: (r) => ["DRAFT", "RELEASED", "IN_PROGRESS"].includes(r.status) },
  { key: "late", label: "Late", match: (r) => r.late },
  { key: "draft", label: "Drafts", match: (r) => r.status === "DRAFT" },
  { key: "done", label: "Completed", match: (r) => ["COMPLETED", "CLOSED"].includes(r.status) },
  { key: "all", label: "All", match: () => true },
];

export function WorkOrderList({ data, canCreate }: { data: WorkOrderListData; canCreate: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = React.useState("open");
  const params = useSearchParams();
  const [newOpen, setNewOpen] = React.useState(() => canCreate && params.get("new") === "1");
  const f = FILTERS.find((x) => x.key === filter)!;
  const rows = React.useMemo(() => data.rows.filter(f.match), [data.rows, f]);
  const columns = React.useMemo<ColumnDef<Row, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Number", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "description", header: "Machine", cell: ({ row }) => <span className="truncate"><span className="font-medium">{row.original.description}</span> <span className="font-mono text-xs text-muted">× {Number(row.original.qty)}</span></span> },
    { accessorKey: "customerName", header: "For", size: 200, cell: ({ row }) => row.original.soNo ? <span className="truncate text-muted">{row.original.customerName} · <span className="font-mono text-xs">{row.original.soNo}</span></span> : <span className="text-subtle">Stock</span> },
    { accessorKey: "dueDate", header: "Due", size: 105, cell: ({ row }) => <span className={cn("font-mono text-xs", row.original.late && "text-danger")}>{row.original.dueDate ? formatDate(row.original.dueDate) : "—"}</span> },
    { accessorKey: "progressPct", header: "Progress", size: 130, cell: ({ getValue }) => <span className="flex items-center gap-2"><span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-foreground/70" style={{ width: `${Number(getValue())}%` }} /></span><span className="font-mono text-xs">{String(getValue())}%</span></span> },
    { accessorKey: "priority", header: "Priority", size: 90, cell: ({ getValue }) => getValue() === "HIGH" ? <Badge tone="attention">High</Badge> : <span className="text-xs text-muted">{getValue() === "LOW" ? "Low" : "Normal"}</span> },
    { accessorKey: "status", header: "Status", size: 130, cell: ({ row }) => <StatusPill status={row.original.late ? "Overdue" : (WO_STATUS_LABEL[row.original.status] ?? row.original.status)} /> },
  ], []);
  const pendingSo = data.salesOrders.filter((s) => !s.covered);
  return (
    <>
      <PageHeader title="Work orders" description="One work order per machine build. Release to freeze the BOM and get serial numbers; issue materials, run the stages, test, then complete into finished goods." actions={canCreate ? <Button variant="primary" onClick={() => setNewOpen(true)}><Plus /> New work order</Button> : undefined} />
      {canCreate && pendingSo.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-accent-soft px-3 py-2 text-sm">
          <GitBranch className="size-4" /> {pendingSo.length} confirmed machine order{pendingSo.length > 1 ? "s have" : " has"} no work order: {pendingSo.slice(0, 3).map((s) => <FromSo key={s.id} so={s} />)}
        </div>
      )}
      <DataTable data={rows} columns={columns} getRowId={(r) => r.id} onSelect={(r) => router.push(`/make/work-orders/${r.id}`)} searchPlaceholder="Filter by number, machine, customer…" exportFileName="work-orders"
        toolbar={<div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Status filter">{FILTERS.map((x) => <button key={x.key} type="button" role="radio" aria-checked={filter === x.key} onClick={() => setFilter(x.key)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", filter === x.key ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{x.label} <span className="font-mono text-subtle">{data.rows.filter(x.match).length}</span></button>)}</div>}
        emptyState={<EmptyState icon={Factory} title="No work orders here" description="Create work orders from a confirmed sales order, or build for stock." actions={canCreate ? <Button variant="primary" onClick={() => setNewOpen(true)}><Plus /> New work order</Button> : undefined} />}
      />
      <NewWorkOrder open={newOpen} onClose={() => setNewOpen(false)} data={data} />
    </>
  );
}

function FromSo({ so }: { so: WorkOrderListData["salesOrders"][number] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
      setBusy(true);
      const r = await workOrdersFromSoAction(so.id);
      setBusy(false);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Created ${r.data!.docNos.join(", ")}`);
      router.refresh();
    }}>{busy && <Loader2 className="animate-spin" />}{so.label}</Button>
  );
}

function NewWorkOrder({ open, onClose, data }: { open: boolean; onClose: () => void; data: WorkOrderListData }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [v, setV] = React.useState({ itemId: "", qty: "1", dueDate: "", priority: "NORMAL", soId: "", notes: "" });
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    setBusy(true);
    const r = await saveWorkOrderAction({ docDate: today, itemId: v.itemId, qty: v.qty, dueDate: v.dueDate || null, priority: v.priority, soId: v.soId || null, notes: v.notes });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Work order created as draft");
    router.push(`/make/work-orders/${r.data!.id}`);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="New work order" description="The BOM is copied from the machine's template and exploded through sub-assemblies. Six standard stages are planned.">
        <div className="space-y-3">
          <Field label="Machine / sub-assembly to build" required><Combobox aria-label="Machine" value={v.itemId} onChange={(x) => setV({ ...v, itemId: x })} options={data.items.map((i) => ({ value: i.id, label: i.label, hint: i.type === "FINISHED" ? "Machine" : "Sub-assembly" }))} placeholder="Pick a machine" /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Quantity" htmlFor="nw-q" required><Input id="nw-q" className="text-right font-mono" value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value })} /></Field>
            <Field label="Due" htmlFor="nw-d"><Input id="nw-d" type="date" value={v.dueDate} onChange={(e) => setV({ ...v, dueDate: e.target.value })} /></Field>
            <Field label="Priority" htmlFor="nw-p"><NativeSelect id="nw-p" value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></NativeSelect></Field>
          </div>
          <Field label="Against sales order" htmlFor="nw-so" hint="Leave empty to build for stock."><NativeSelect id="nw-so" value={v.soId} onChange={(e) => setV({ ...v, soId: e.target.value })}><option value="">— Stock build —</option>{data.salesOrders.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</NativeSelect></Field>
          <Field label="Notes" htmlFor="nw-n"><Textarea id="nw-n" rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !v.itemId} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />} Create draft</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function WoLink({ id, no }: { id: string; no: string }) {
  return <Link className="font-mono text-xs text-info hover:underline" href={`/make/work-orders/${id}`}>{no}</Link>;
}
