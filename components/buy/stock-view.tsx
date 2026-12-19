"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { AlertTriangle, ArrowRightLeft, Ban, Boxes, CheckCheck, ClipboardList, DoorOpen, Loader2, PackageMinus, PackagePlus, Plus, Printer, Send, Trash2 } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { DL, SectionTitle } from "@/components/records/record-extras";
import { STOCK_REF_LABEL } from "@/lib/stock";
import { formatDate, formatINRCompact, formatIndianNumber } from "@/lib/format";
import { cancelStockDocAction, gatePassReturnedAction, postStockDocAction, saveStockDocAction } from "@/server/actions/stock";
import type { StockData, loadItemLedger } from "@/server/queries/buy";
import { cn } from "@/lib/utils";

type Item = StockData["items"][number];
type Doc = StockData["docs"][number];
type Ledger = Awaited<ReturnType<typeof loadItemLedger>>;
type DocType = "ISSUE" | "RETURN" | "TRANSFER" | "ADJUST" | "GATEPASS";
const QTY = (v: string) => formatIndianNumber(v || "0", Number(v) % 1 ? 3 : 0);
const DOC_ICON: Record<DocType, typeof Boxes> = { ISSUE: PackageMinus, RETURN: PackagePlus, TRANSFER: ArrowRightLeft, ADJUST: ClipboardList, GATEPASS: DoorOpen };
const STATUS: Record<string, string> = { DRAFT: "Draft", POSTED: "Posted", CANCELLED: "Cancelled", RETURNED: "Returned" };

export function StockView({ data, ledger, perms }: { data: StockData; ledger: Ledger | null; perms: { create: boolean; approve: boolean; cancel: boolean; edit: boolean } }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = React.useState(params.get("tab") ?? "balances");
  const [newType, setNewType] = React.useState<DocType | null>(() => { const n = params.get("new"); return perms.create && n && ["ISSUE", "RETURN", "TRANSFER", "ADJUST", "GATEPASS"].includes(n) ? (n as DocType) : null; });
  const switchTab = (t: string) => { setTab(t); const n = new URLSearchParams(params.toString()); n.set("tab", t); n.delete("id"); router.replace(`${pathname}?${n}`, { scroll: false }); };
  const lowCount = data.items.filter((i) => i.low).length;
  const gp = data.docs.filter((d) => d.docType === "GATEPASS");
  const overdue = gp.filter((d) => d.overdue).length;
  const total = data.items.reduce((s, i) => s + Number(i.value ?? 0), 0);

  return (
    <>
      <PageHeader title="Stock" description="Weighted-average stock by location. Every movement is a posted document; cancelling posts the opposite movement." actions={perms.create ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="primary"><Plus /> New movement</Button></DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => setNewType("ISSUE")}><PackageMinus /> Material issue</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNewType("RETURN")}><PackagePlus /> Material return</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNewType("TRANSFER")}><ArrowRightLeft /> Transfer between locations</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNewType("ADJUST")}><ClipboardList /> Physical count adjustment</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNewType("GATEPASS")}><DoorOpen /> Gate pass</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : undefined} />
      <Tabs value={tab} onValueChange={switchTab}>
        <TabsList>
          <TabsTrigger value="balances">Balances{lowCount > 0 && <Badge tone="attention" className="ml-1.5">{lowCount} low</Badge>}</TabsTrigger>
          <TabsTrigger value="docs">Movements</TabsTrigger>
          <TabsTrigger value="gatepass">Gate passes{overdue > 0 && <Badge tone="danger" className="ml-1.5">{overdue} overdue</Badge>}</TabsTrigger>
        </TabsList>
        <TabsContent value="balances" className="pt-3"><Balances data={data} ledger={ledger} total={total} /></TabsContent>
        <TabsContent value="docs" className="pt-3"><DocList docs={data.docs.filter((d) => d.docType !== "GATEPASS")} data={data} perms={perms} /></TabsContent>
        <TabsContent value="gatepass" className="pt-3"><DocList docs={gp} data={data} perms={perms} gatePass /></TabsContent>
      </Tabs>
      <NewStockDoc key={newType ?? "none"} type={newType} onClose={() => setNewType(null)} data={data} canApprove={perms.approve} />
    </>
  );
}

function Balances({ data, ledger, total }: { data: StockData; ledger: Ledger | null; total: number }) {
  const { selectedId, select } = useSplitSelection();
  const [loc, setLoc] = React.useState("");
  const [only, setOnly] = React.useState<"stock" | "low" | "all">("stock");
  const rows = React.useMemo(() => data.items.filter((i) => (only === "all" ? true : only === "low" ? i.low : Number(loc ? (i.at[loc] ?? 0) : i.qty) !== 0)), [data.items, only, loc]);
  const columns = React.useMemo<ColumnDef<Item, unknown>[]>(() => [
    { accessorKey: "code", header: "Code", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "name", header: "Item", cell: ({ row }) => <span className="truncate">{row.original.name}{row.original.low && <Badge tone="attention" className="ml-2">Below reorder</Badge>}</span> },
    { accessorKey: "type", header: "Type", size: 110, cell: ({ getValue }) => <span className="text-xs text-muted">{String(getValue()).replace("_", " ").toLowerCase()}</span> },
    ...(loc ? [] : data.locations.filter((l) => data.items.some((i) => i.at[l.id])).slice(0, 4).map((l): ColumnDef<Item, unknown> => ({ id: `loc-${l.id}`, header: l.code, size: 90, meta: { align: "right" }, accessorFn: (r) => Number(r.at[l.id] ?? 0), cell: ({ row }) => <span className="font-mono text-xs">{row.original.at[l.id] ? QTY(row.original.at[l.id]!) : <span className="text-subtle">·</span>}</span> }))),
    { id: "qty", header: loc ? "On hand" : "Total", size: 110, meta: { align: "right" }, accessorFn: (r) => Number(loc ? (r.at[loc] ?? 0) : r.qty), cell: ({ row }) => <span className={cn("font-mono", Number(row.original.qty) < 0 && "text-danger")}>{QTY(loc ? (row.original.at[loc] ?? "0") : row.original.qty)} <span className="text-xs text-muted">{row.original.uomCode}</span></span> },
    { accessorKey: "reorderLevel", header: "Reorder at", size: 95, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs text-muted">{String(getValue() || "—")}</span> },
    ...(data.hideValue ? [] : [{ accessorKey: "value", header: "Value", size: 120, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue() ?? "0")} /> } as ColumnDef<Item, unknown>]),
  ], [data, loc]);
  const sel = data.items.find((i) => i.id === selectedId);
  return (
    <SplitView
      list={
        <DataTable data={rows} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by code or item…" exportFileName="stock-balances"
          toolbar={
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect aria-label="Location" className="h-8 w-48" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">All locations</option>{data.locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}</NativeSelect>
              <div className="flex gap-1" role="radiogroup" aria-label="Show">
                {([["stock", "In stock"], ["low", "Below reorder"], ["all", "All items"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={only === k} onClick={() => setOnly(k)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", only === k ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{l}</button>)}
              </div>
              {!data.hideValue && <span className="font-mono text-xs text-subtle">value {formatINRCompact(total)}</span>}
            </div>
          }
          emptyState={<EmptyState icon={Boxes} title="Nothing here" description="Stock arrives with goods receipts, production and returns. Post an opening adjustment to start." />}
        />
      }
      detailTitle={sel && <span><span className="font-mono">{sel.code}</span> · {sel.name}</span>}
      detail={sel ? (
        <div className="space-y-4">
          <div>
            <SectionTitle>By location</SectionTitle>
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {data.locations.filter((l) => sel.at[l.id]).map((l) => <li key={l.id} className="flex justify-between px-3 py-1.5"><span>{l.name} <span className="font-mono text-xs text-muted">{l.code}</span></span><span className="font-mono">{QTY(sel.at[l.id]!)} {sel.uomCode}</span></li>)}
              {!Object.keys(sel.at).length && <li className="px-3 py-2 text-muted">No stock anywhere.</li>}
            </ul>
            {sel.rate && <p className="mt-1 text-xs text-muted">Weighted average rate <span className="font-mono">₹{sel.rate}</span> per {sel.uomCode}</p>}
          </div>
          <div>
            <SectionTitle>Ledger (latest first)</SectionTitle>
            {!ledger || ledger.length === 0 ? <p className="text-sm text-muted">No movements yet.</p> : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead className="border-b border-border text-left text-muted"><tr><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Ref</th><th className="px-2 py-1.5">Location</th><th className="px-2 py-1.5 text-right">In</th><th className="px-2 py-1.5 text-right">Out</th><th className="px-2 py-1.5 text-right">Balance</th>{!data.hideValue && <th className="px-2 py-1.5 text-right">Rate</th>}</tr></thead>
                  <tbody>
                    {ledger.map((r) => (
                      <tr key={r.id} className="border-b border-border last:border-0">
                        <td className="px-2 py-1 font-mono">{formatDate(r.date)}</td>
                        <td className="px-2 py-1">{r.href ? <Link className="text-info hover:underline" href={r.href}>{r.refNo}</Link> : r.refNo} <span className="text-muted">{STOCK_REF_LABEL[r.refType] ?? r.refType}</span>{r.serialNo && <span className="block font-mono text-muted">{r.serialNo}</span>}</td>
                        <td className="px-2 py-1 text-muted">{r.location}</td>
                        <td className="px-2 py-1 text-right font-mono text-success">{Number(r.qtyIn) ? QTY(r.qtyIn) : ""}</td>
                        <td className="px-2 py-1 text-right font-mono text-danger">{Number(r.qtyOut) ? QTY(r.qtyOut) : ""}</td>
                        <td className="px-2 py-1 text-right font-mono">{QTY(r.balanceQty)}</td>
                        {!data.hideValue && <td className="px-2 py-1 text-right font-mono">{r.rate}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    />
  );
}

function DocList({ docs, data, perms, gatePass }: { docs: Doc[]; data: StockData; perms: { create: boolean; approve: boolean; cancel: boolean; edit: boolean }; gatePass?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [selected, setSelected] = React.useState<string | null>(params.get("doc"));
  const [filter, setFilter] = React.useState(gatePass ? "out" : "all");
  const [cancel, setCancel] = React.useState<Doc | null>(null);
  const [busy, setBusy] = React.useState(false);
  const rows = docs.filter((d) => filter === "all" ? true : filter === "out" ? d.status === "POSTED" && d.returnable : filter === "overdue" ? d.overdue : filter === "draft" ? d.status === "DRAFT" : d.docType === filter);
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => { setBusy(true); const r = await fn(); setBusy(false); if (!r.ok) return void toast.error(r.error); toast.success(msg); router.refresh(); };
  const columns = React.useMemo<ColumnDef<Doc, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Number", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "docDate", header: "Date", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    ...(gatePass
      ? [{ accessorKey: "partyName", header: "Taken by", cell: ({ row }: { row: { original: Doc } }) => <span className="truncate">{row.original.partyName}<span className="text-muted"> · {row.original.purpose}</span></span> } as ColumnDef<Doc, unknown>,
        { accessorKey: "expectedReturn", header: "Return by", size: 110, cell: ({ row }: { row: { original: Doc } }) => row.original.returnable ? <span className={cn("font-mono text-xs", row.original.overdue && "text-danger")}>{row.original.expectedReturn ? formatDate(row.original.expectedReturn) : "—"}</span> : <span className="text-xs text-muted">Non-returnable</span> } as ColumnDef<Doc, unknown>]
      : [{ accessorKey: "label", header: "Type", size: 150 } as ColumnDef<Doc, unknown>,
        { id: "route", header: "From → to", cell: ({ row }: { row: { original: Doc } }) => <span className="truncate text-muted">{[row.original.from, row.original.to].filter(Boolean).join(" → ")}</span> } as ColumnDef<Doc, unknown>]),
    { id: "items", header: "Items", size: 70, meta: { align: "right" }, accessorFn: (r) => r.lines.length, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "status", header: "Status", size: 120, cell: ({ row }) => <StatusPill status={row.original.overdue ? "Overdue" : (STATUS[row.original.status] ?? row.original.status)} /> },
  ], [gatePass]);
  const sel = docs.find((d) => d.id === selected);
  const FILTERS = gatePass ? [["out", "Out (returnable)"], ["overdue", "Overdue"], ["draft", "Drafts"], ["all", "All"]] : [["all", "All"], ["draft", "Drafts"], ["ISSUE", "Issues"], ["RETURN", "Returns"], ["TRANSFER", "Transfers"], ["ADJUST", "Adjustments"]];
  return (
    <SplitView
      list={
        <DataTable data={rows} columns={columns} getRowId={(r) => r.id} selectedId={selected} onSelect={(r) => setSelected(r.id)} searchPlaceholder="Filter by number, party…" exportFileName={gatePass ? "gate-passes" : "stock-movements"}
          toolbar={<div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Filter">{FILTERS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={filter === k} onClick={() => setFilter(k!)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", filter === k ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{l}</button>)}</div>}
          emptyState={<EmptyState icon={gatePass ? DoorOpen : ArrowRightLeft} title={gatePass ? "No gate passes here" : "No movements here"} description={gatePass ? "Raise a gate pass when goods leave the factory without an invoice — job work, repairs, samples." : "Issues, returns, transfers and count adjustments appear here."} />}
        />
      }
      detailTitle={sel && <span className="font-mono">{sel.docNo}</span>}
      detail={sel ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={sel.overdue ? "Overdue" : (STATUS[sel.status] ?? sel.status)} />
            <span className="text-sm text-muted">{sel.label} · {formatDate(sel.docDate)}</span>
            <div className="ml-auto flex gap-2">
              {sel.docType === "GATEPASS" && <Button size="sm" variant="outline" asChild><a href={`/api/stock/${sel.id}/pdf`} target="_blank" rel="noreferrer"><Printer /> Print</a></Button>}
              {sel.status === "DRAFT" && perms.create && (sel.docType !== "ADJUST" || perms.approve) && <Button size="sm" variant="primary" disabled={busy} onClick={() => void act(() => postStockDocAction(sel.id), "Posted")}><Send /> Post</Button>}
              {sel.docType === "GATEPASS" && sel.returnable && sel.status === "POSTED" && perms.edit && <Button size="sm" variant="primary" disabled={busy} onClick={() => void act(() => gatePassReturnedAction(sel.id), "Marked returned")}><CheckCheck /> Mark returned</Button>}
              {sel.status !== "CANCELLED" && sel.status !== "RETURNED" && perms.cancel && <Button size="sm" variant="outline" onClick={() => setCancel(sel)}><Ban /> Cancel</Button>}
            </div>
          </div>
          {sel.overdue && <p className="flex items-center gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger"><AlertTriangle className="size-4" /> Expected back on {formatDate(sel.expectedReturn)} — follow up with {sel.partyName}.</p>}
          {sel.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {sel.cancelledReason}</p>}
          <DL items={[
            ...(sel.from ? [["From", sel.from] as [string, React.ReactNode]] : []),
            ...(sel.to ? [["To", sel.to] as [string, React.ReactNode]] : []),
            ...(sel.partyName ? [["Party", sel.partyName] as [string, React.ReactNode]] : []),
            ...(sel.purpose ? [["Purpose", sel.purpose] as [string, React.ReactNode]] : []),
            ...(sel.vehicleNo ? [["Vehicle", sel.vehicleNo] as [string, React.ReactNode]] : []),
            ...(sel.reason ? [["Reason", sel.reason] as [string, React.ReactNode]] : []),
            ...(sel.workOrderId ? [["Work order", <Link key="wo" className="text-info hover:underline" href={`/make/work-orders/${sel.workOrderId}`}>Open work order</Link>] as [string, React.ReactNode]] : []),
            ...(sel.postedBy ? [["Posted by", sel.postedBy] as [string, React.ReactNode]] : []),
            ...(sel.returnedAt ? [["Returned", formatDate(sel.returnedAt)] as [string, React.ReactNode]] : []),
          ]} />
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Item</th>{sel.docType === "ADJUST" && <><th className="py-1 text-right">System</th><th className="py-1 text-right">Counted</th></>}<th className="py-1 text-right">{sel.docType === "ADJUST" ? "Difference" : "Qty"}</th></tr></thead>
            <tbody>{sel.lines.map((l) => <tr key={l.id} className="border-t border-border"><td className="py-1.5">{l.description}{l.serialNo && <span className="block font-mono text-xs text-muted">{l.serialNo}</span>}</td>{sel.docType === "ADJUST" && <><td className="py-1.5 text-right font-mono">{QTY(l.systemQty)}</td><td className="py-1.5 text-right font-mono">{QTY(l.countedQty)}</td></>}<td className={cn("py-1.5 text-right font-mono", Number(l.qty) < 0 && "text-danger")}>{QTY(l.qty)} <span className="text-xs text-muted">{l.uomCode}</span></td></tr>)}</tbody>
          </table>
          <CancelStock doc={cancel} onClose={() => setCancel(null)} />
        </div>
      ) : null}
    />
  );
}

function CancelStock({ doc, onClose }: { doc: Doc | null; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = React.useState("");
  return (
    <Dialog open={!!doc} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Cancel ${doc?.docNo ?? ""}`} description={doc?.status === "POSTED" && doc.docType !== "GATEPASS" ? "The stock movement is reversed with an opposite entry." : "The document is kept with the reason."}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await cancelStockDocAction(doc!.id, reason); if (!r.ok) return void toast.error(r.error); toast.success("Cancelled"); setReason(""); onClose(); router.refresh(); }}>
          <Field label="Reason" htmlFor="cs-r" required><Textarea id="cs-r" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={reason.trim().length < 3}>Cancel document</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const TITLE: Record<DocType, { title: string; desc: string }> = {
  ISSUE: { title: "Material issue", desc: "Issue material from a store — to a work order or for general use. Work-order issues are easier from the work order itself." },
  RETURN: { title: "Material return", desc: "Unused material coming back to a store, at the rate it was issued." },
  TRANSFER: { title: "Stock transfer", desc: "Move stock between locations at the average rate." },
  ADJUST: { title: "Physical count adjustment", desc: "Enter what you counted; the difference is posted. Posting needs approval rights." },
  GATEPASS: { title: "Gate pass", desc: "Goods leaving the factory without an invoice. Returnable passes are followed up until they come back." },
};

function NewStockDoc({ type, onClose, data, canApprove }: { type: DocType | null; onClose: () => void; data: StockData; canApprove: boolean }) {
  const router = useRouter();
  const store = data.locations.find((l) => l.kind === "STORE")?.id ?? data.locations[0]?.id ?? "";
  const [h, setH] = React.useState({ fromLocationId: type === "RETURN" || type === "GATEPASS" ? "" : store, toLocationId: type === "RETURN" ? store : "", workOrderId: "", partyName: "", vendorId: "", returnable: true, expectedReturn: "", purpose: "", vehicleNo: "", reason: "" });
  const [lines, setLines] = React.useState([{ itemId: "", qty: "1", countedQty: "", serialNo: "" }]);
  const [busy, setBusy] = React.useState(false);
  if (!type) return null;
  const Icon = DOC_ICON[type];
  const items = data.items.map((i) => ({ value: i.id, label: `${i.code} · ${i.name}`, hint: `${QTY(h.fromLocationId ? (i.at[h.fromLocationId] ?? "0") : i.qty)} ${i.uomCode}` }));
  const save = async (post: boolean) => {
    setBusy(true);
    const r = await saveStockDocAction({ docType: type, docDate: new Date().toISOString().slice(0, 10), ...h, fromLocationId: h.fromLocationId || null, toLocationId: h.toLocationId || null, workOrderId: h.workOrderId || null, vendorId: h.vendorId || null, expectedReturn: h.expectedReturn || null, lines: lines.filter((l) => l.itemId).map((l) => ({ itemId: l.itemId, qty: l.qty, countedQty: l.countedQty, serialNo: l.serialNo || null })) }, post);
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`${TITLE[type].title} ${r.data!.docNo} ${post ? "posted" : "saved as draft"}`);
    onClose();
    router.refresh();
  };
  const canPost = type !== "ADJUST" || canApprove;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={TITLE[type].title} description={TITLE[type].desc} className="max-w-2xl">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {(type === "ISSUE" || type === "TRANSFER" || type === "ADJUST") && <Field label={type === "ADJUST" ? "Location counted" : "From location"} htmlFor="ns-from" required><NativeSelect id="ns-from" value={h.fromLocationId} onChange={(e) => setH({ ...h, fromLocationId: e.target.value })}>{data.locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}</NativeSelect></Field>}
            {(type === "RETURN" || type === "TRANSFER") && <Field label="To location" htmlFor="ns-to" required><NativeSelect id="ns-to" value={h.toLocationId} onChange={(e) => setH({ ...h, toLocationId: e.target.value })}><option value="">—</option>{data.locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}</NativeSelect></Field>}
            {(type === "ISSUE" || type === "RETURN") && <Field label="Work order" htmlFor="ns-wo"><NativeSelect id="ns-wo" value={h.workOrderId} onChange={(e) => setH({ ...h, workOrderId: e.target.value })}><option value="">General / maintenance</option>{data.workOrders.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</NativeSelect></Field>}
            {type === "ADJUST" && <Field label="Reason" htmlFor="ns-reason" required className="col-span-2"><Input id="ns-reason" value={h.reason} onChange={(e) => setH({ ...h, reason: e.target.value })} placeholder="Quarterly physical count" /></Field>}
            {type === "GATEPASS" && <>
              <Field label="Taken by (party)" htmlFor="ns-party" required><Input id="ns-party" value={h.partyName} onChange={(e) => setH({ ...h, partyName: e.target.value })} /></Field>
              <Field label="Vendor (job work)" htmlFor="ns-vendor"><NativeSelect id="ns-vendor" value={h.vendorId} onChange={(e) => { const v = data.vendors.find((x) => x.id === e.target.value); setH({ ...h, vendorId: e.target.value, partyName: h.partyName || v?.name || "" }); }}><option value="">—</option>{data.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</NativeSelect></Field>
              <Field label="Purpose" htmlFor="ns-purpose"><Input id="ns-purpose" value={h.purpose} onChange={(e) => setH({ ...h, purpose: e.target.value })} placeholder="Job work — painting" /></Field>
              <Field label="Vehicle no." htmlFor="ns-veh"><Input id="ns-veh" value={h.vehicleNo} onChange={(e) => setH({ ...h, vehicleNo: e.target.value.toUpperCase() })} /></Field>
              <label className="flex items-center gap-2 text-sm"><Switch checked={h.returnable} onCheckedChange={(c) => setH({ ...h, returnable: c })} aria-label="Returnable" /> Returnable</label>
              {h.returnable && <Field label="Expected back by" htmlFor="ns-ret"><Input id="ns-ret" type="date" value={h.expectedReturn} onChange={(e) => setH({ ...h, expectedReturn: e.target.value })} /></Field>}
            </>}
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Item</th><th className="w-28 py-1 text-right">{type === "ADJUST" ? "Counted" : "Qty"}</th>{type === "GATEPASS" && <th className="w-32 py-1">Serial / note</th>}<th className="w-8" /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="py-1.5 pr-2"><Combobox aria-label={`Item ${i + 1}`} value={l.itemId} onChange={(v) => setLines((s) => s.map((x, j) => (j === i ? { ...x, itemId: v } : x)))} options={items} placeholder="Pick item" className="h-8" /></td>
                  <td className="py-1.5"><Input aria-label={`${type === "ADJUST" ? "Counted" : "Quantity"} ${i + 1}`} className="h-8 text-right font-mono" value={type === "ADJUST" ? l.countedQty : l.qty} onChange={(e) => setLines((s) => s.map((x, j) => (j === i ? (type === "ADJUST" ? { ...x, countedQty: e.target.value } : { ...x, qty: e.target.value }) : x)))} /></td>
                  {type === "GATEPASS" && <td className="py-1.5 pl-2"><Input aria-label={`Serial ${i + 1}`} className="h-8" value={l.serialNo} onChange={(e) => setLines((s) => s.map((x, j) => (j === i ? { ...x, serialNo: e.target.value } : x)))} /></td>}
                  <td>{lines.length > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Remove item ${i + 1}`} onClick={() => setLines((s) => s.filter((_, j) => j !== i))}><Trash2 /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button size="sm" variant="ghost" onClick={() => setLines((s) => [...s, { itemId: "", qty: "1", countedQty: "", serialNo: "" }])}><Plus /> Add item</Button>
          <div className="flex items-center justify-end gap-2">
            {!canPost && <span className="mr-auto text-xs text-muted">Saved as draft — someone with approval rights posts it.</span>}
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="outline" disabled={busy} onClick={() => void save(false)}>Save draft</Button>
            {canPost && <Button variant="primary" disabled={busy || !lines.some((l) => l.itemId)} onClick={() => void save(true)}>{busy ? <Loader2 className="animate-spin" /> : <Icon />} {type === "GATEPASS" ? "Issue gate pass" : "Post"}</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
