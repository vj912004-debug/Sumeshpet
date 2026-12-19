"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Cable, Headset, Loader2, Pencil, Plus, Printer, ShieldCheck, FlaskConical } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { FilterChips, VERDICT_TONE, useNewParam } from "./common";
import { OilTrend } from "./oil-trend";
import { CALL_KIND_LABEL, CALL_STATUS_LABEL, COVERAGE_LABEL, EQUIPMENT_KIND_LABEL, AMC_STATUS_LABEL } from "@/lib/rent-serve";
import { VERDICT_LABEL, type Verdict } from "@/lib/oil";
import { formatDate, formatDateTime } from "@/lib/format";
import { saveEquipmentAction } from "@/server/actions/serve";
import type { CustomerPick, EquipmentDetail, EquipmentRow } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

const STAGE: Record<string, string> = { BEFORE: "Before", AFTER: "After", ROUTINE: "Routine", LAB: "Lab" };
const FILTERS: { key: string; label: string; match: (r: EquipmentRow) => boolean }[] = [
  { key: "active", label: "Active", match: (r) => r.isActive },
  { key: "alert", label: "Oil alerts", match: (r) => r.isActive && r.oilVerdict === "FAIL" },
  { key: "watch", label: "Watch", match: (r) => r.isActive && r.oilVerdict === "WARN" },
  { key: "warranty", label: "In warranty", match: (r) => r.isActive && r.inWarranty },
  { key: "amc", label: "Under AMC", match: (r) => r.isActive && !!r.amcNo },
  { key: "all", label: "All", match: () => true },
];

type Detail = EquipmentDetail & { qrSvg: string; qrUrl: string };

export function EquipmentList({ rows, preview, customers, canCreate }: { rows: EquipmentRow[]; preview: Detail | null; customers: CustomerPick; canCreate: boolean }) {
  const router = useRouter();
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState(rows.some((r) => r.oilVerdict === "FAIL" && r.isActive) ? "alert" : "active");
  const [newOpen, setNewOpen] = useNewParam(canCreate);
  const [edit, setEditState] = React.useState<EquipmentDetail["equipment"] | "new" | null>(newOpen ? "new" : null);
  const setEdit = (v: EquipmentDetail["equipment"] | "new" | null, then?: string) => {
    setEditState(v);
    if (!v && (newOpen || then)) setNewOpen(false, then);
  };
  const f = FILTERS.find((x) => x.key === filter)!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const columns = React.useMemo<ColumnDef<EquipmentRow, unknown>[]>(() => [
    { accessorKey: "name", header: "Equipment", cell: ({ row }) => <span className="block truncate"><span className="font-medium">{row.original.name}</span><span className="block truncate text-xs text-muted">{EQUIPMENT_KIND_LABEL[row.original.kind]}{row.original.serialNo ? ` · ${row.original.serialNo}` : ""}{row.original.make ? ` · ${row.original.make}` : ""}</span></span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="truncate text-sm">{row.original.customerName}<span className="text-muted"> · {row.original.city}</span></span> },
    { accessorKey: "oilVerdict", header: "Oil", size: 120, cell: ({ row }) => row.original.oilVerdict ? <span className={cn("text-xs font-medium", VERDICT_TONE[row.original.oilVerdict])} title={row.original.oilAlert}>{VERDICT_LABEL[row.original.oilVerdict as Verdict]}</span> : <span className="text-xs text-subtle">Not tested</span> },
    { id: "cover", header: "Cover", size: 140, accessorFn: (r) => (r.amcNo ? `AMC ${r.amcNo}` : r.inWarranty ? "Warranty" : ""), cell: ({ row }) => <span className="text-xs text-muted">{row.original.amcNo ? <span className="font-mono">{row.original.amcNo}</span> : row.original.inWarranty ? `Warranty to ${formatDate(row.original.warrantyUntil!)}` : "—"}</span> },
    { accessorKey: "calls", header: "Calls", size: 70, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  ], []);
  return (
    <>
      <PageHeader title="Equipment & oil trends" description="Customers' transformers and Sumesh machines: warranty, AMC cover, complaint history and oil test trends against limits."
        actions={canCreate ? <Button variant="primary" onClick={() => setEdit("new")}><Plus /> Add equipment</Button> : undefined} />
      <SplitView
        list={<DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by name, serial, customer…" exportFileName="equipment"
          toolbar={<FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} dangerKeys={["alert"]} />}
          emptyState={<EmptyState icon={Cable} title="No equipment here" description="Register a customer's transformer or a machine we sold to track its oil health, warranty and service history." actions={canCreate ? <Button variant="primary" onClick={() => setEdit("new")}><Plus /> Add equipment</Button> : undefined} />} />}
        detailTitle={preview && <span>{preview.equipment.name}</span>}
        detail={preview && preview.equipment.id === selectedId ? <EquipmentView key={preview.equipment.id} data={preview} onEdit={() => setEdit(preview.equipment)} /> : null}
      />
      {edit && <EquipmentDialog equipment={edit === "new" ? null : edit} customers={customers} onClose={() => setEdit(null)} onSaved={(id) => setEdit(null, `/serve/equipment?id=${id}`)} />}
    </>
  );
}

function EquipmentView({ data, onEdit }: { data: Detail; onEdit: () => void }) {
  const e = data.equipment;
  const today = new Date().toISOString().slice(0, 10);
  const inWarranty = !!e.warrantyUntil && e.warrantyUntil >= today;
  const amc = data.amcs.find((a) => a.status === "ACTIVE" && a.startDate <= today && a.endDate >= today);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{EQUIPMENT_KIND_LABEL[e.kind]}</Badge>
        {inWarranty && <Badge tone="success"><ShieldCheck className="size-3" /> Warranty to {formatDate(e.warrantyUntil!)}</Badge>}
        {amc && <Badge tone="info">AMC {amc.docNo}</Badge>}
        {!e.isActive && <Badge>Inactive</Badge>}
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" asChild><Link href={`/serve/calls?new=1&customer=${e.customerId}&equipment=${e.id}`}><Headset /> Log call</Link></Button>
          <Button variant="outline" size="sm" asChild><Link href={`/serve/lab?new=1&customer=${e.customerId}&equipment=${e.id}`}><FlaskConical /> Lab report</Link></Button>
          {data.canEdit && <Button variant="outline" size="icon-sm" aria-label="Edit equipment" onClick={onEdit}><Pencil /></Button>}
        </div>
      </div>
      {e.oilVerdict === "FAIL" && <p className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> <span><span className="font-semibold">Oil action needed.</span> {e.oilAlert}</span></p>}
      {e.oilVerdict === "WARN" && <p className="rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-text"><span className="font-semibold">Watch:</span> {e.oilAlert}</p>}
      <Tabs defaultValue="oil">
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="oil">Oil trend</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="calls">Complaints <span className="ml-1 font-mono text-subtle">{data.calls.length}</span></TabsTrigger>
          <TabsTrigger value="qr">QR</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="oil" className="space-y-4 pt-3">
          <OilTrend params={data.params} readings={data.readings} />
          {data.readings.length > 0 && (
            <details className="rounded-lg border border-border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">All readings ({data.readings.length})</summary>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-2 py-1.5 text-left font-medium">Date</th><th className="px-2 py-1.5 text-left font-medium">Stage</th>{data.params.map((p) => <th key={p.code} className="px-2 py-1.5 text-right font-medium">{p.code}</th>)}<th className="px-2 py-1.5 text-left font-medium">Verdict</th></tr></thead>
                  <tbody>{[...data.readings].reverse().map((r) => (
                    <tr key={r.id} className="border-t border-border"><td className="px-2 py-1 font-mono text-xs">{formatDate(r.takenAt)}</td><td className="px-2 py-1 text-xs">{STAGE[r.stage]}</td>{data.params.map((p) => <td key={p.code} className="px-2 py-1 text-right font-mono text-xs">{r.values[p.code] ?? "—"}</td>)}<td className={cn("px-2 py-1 text-xs font-medium", VERDICT_TONE[r.verdict])} title={r.flags}>{VERDICT_LABEL[r.verdict as Verdict]}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </details>
          )}
          {data.labs.length > 0 && <div><SectionTitle>Lab reports</SectionTitle><ul className="flex flex-wrap gap-2 text-sm">{data.labs.map((l) => <li key={l.id}><Link className="font-mono text-xs text-info hover:underline" href={`/serve/lab?id=${l.id}`}>{l.docNo}</Link> <span className={cn("text-xs", VERDICT_TONE[l.verdict])}>{VERDICT_LABEL[l.verdict as Verdict]}</span></li>)}</ul></div>}
        </TabsContent>
        <TabsContent value="details" className="space-y-4 pt-3">
          <DL items={[
            ["Customer", <Link key="c" className="hover:underline" href={`/sell/customers?id=${e.customerId}`}>{e.customerName}</Link>], ["Site", e.site || "—"],
            ["Serial no.", e.serialNo || "—"], ["Make", e.make || "—"], ["Rating", e.ratingKva ? `${e.ratingKva.toLocaleString("en-IN")} kVA` : "—"], ["Voltage class", e.voltageClass || "—"],
            ["Oil quantity", e.oilQtyLtr ? `${e.oilQtyLtr.toLocaleString("en-IN")} L` : "—"], ["Year", e.yearOfMfg ?? "—"], ["Commissioned", e.commissionedOn ? formatDate(e.commissionedOn) : "—"],
            ["Warranty until", e.warrantyUntil ? formatDate(e.warrantyUntil) : "—"], ["Last oil test", e.oilCheckedAt ? formatDateTime(e.oilCheckedAt) : "—"], ["Model sold", e.itemName || "—"],
          ]} />
          {data.amcs.length > 0 && <div><SectionTitle>AMC contracts</SectionTitle><ul className="space-y-1 text-sm">{data.amcs.map((a) => <li key={a.id} className="flex items-center gap-2"><Link className="font-mono text-xs text-info hover:underline" href={`/serve/amc?id=${a.id}`}>{a.docNo}</Link><span className="text-muted">{formatDate(a.startDate)} – {formatDate(a.endDate)}</span><StatusPill status={AMC_STATUS_LABEL[a.status]!} /></li>)}</ul></div>}
        </TabsContent>
        <TabsContent value="calls" className="pt-3">
          {data.calls.length === 0 ? <p className="text-sm text-muted">No complaints or service calls on this equipment.</p> : (
            <ol className="space-y-2">{data.calls.map((c) => (
              <li key={c.id} className="rounded-lg border border-border p-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2"><Link className="font-mono text-xs text-info hover:underline" href={`/serve/calls?id=${c.id}`}>{c.docNo}</Link><span>{CALL_KIND_LABEL[c.kind]}</span><span className="text-xs text-muted">{formatDate(c.reportedAt)} · {COVERAGE_LABEL[c.coverage]}</span><span className="ml-auto"><StatusPill status={CALL_STATUS_LABEL[c.status]!} /></span></div>
                <p className="mt-1 text-xs text-muted">{c.description}</p>
                {c.resolution && <p className="mt-0.5 text-xs"><span className="font-medium">Fixed:</span> {c.resolution}</p>}
              </li>
            ))}</ol>
          )}
        </TabsContent>
        <TabsContent value="qr" className="pt-3">
          <div id="eq-qr-sticker" className="flex w-fit flex-col items-center gap-2 rounded-lg border border-border bg-white p-4 text-[#0E1726]">
            <div className="w-44 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: data.qrSvg }} />
            <p className="text-center text-xs font-semibold">Scan for service</p>
            <p className="max-w-44 text-center text-[10px]">{e.name}{e.serialNo ? ` · ${e.serialNo}` : ""}</p>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => { const w = window.open("", "_blank", "width=420,height=560"); if (!w) return; w.document.write(`<html><head><title>${e.name}</title></head><body style="font-family:sans-serif;display:flex;justify-content:center;padding:24px">${document.getElementById("eq-qr-sticker")!.outerHTML}</body></html>`); w.document.close(); w.print(); }}><Printer /> Print sticker</Button>
            <a className="truncate text-xs text-info hover:underline" href={data.qrUrl} target="_blank" rel="noreferrer">{data.qrUrl}</a>
          </div>
          <p className="mt-2 max-w-md text-xs text-muted">Customers scan this to raise a service call without logging in. Calls arrive as high priority with source “QR on machine”.</p>
        </TabsContent>
        <TabsContent value="activity" className="space-y-4 pt-3">
          <Attachments entity="CustomerEquipment" entityId={e.id} items={data.extras.attachments} canEdit={data.canEdit} />
          <HistoryList logs={data.extras.logs} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function EquipmentDialog({ equipment: e, customers, onClose, onSaved }: { equipment: EquipmentDetail["equipment"] | null; customers: CustomerPick; onClose: () => void; onSaved: (id: string) => void }) {
  const { run, busy, errors } = useAction();
  const [v, setV] = React.useState({
    customerId: e?.customerId ?? "", siteAddressId: e?.siteAddressId ?? "", kind: (e?.kind ?? "TRANSFORMER") as "TRANSFORMER", name: e?.name ?? "", serialNo: e?.serialNo ?? "", make: e?.make ?? "",
    ratingKva: e?.ratingKva?.toString() ?? "", voltageClass: e?.voltageClass ?? "", oilQtyLtr: e?.oilQtyLtr?.toString() ?? "", yearOfMfg: e?.yearOfMfg?.toString() ?? "",
    commissionedOn: e?.commissionedOn ?? "", warrantyUntil: e?.warrantyUntil ?? "",
  });
  const set = (k: keyof typeof v) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((p) => ({ ...p, [k]: ev.target.value }));
  const sites = customers.find((c) => c.id === v.customerId)?.addresses ?? [];
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const r = await run(() => saveEquipmentAction({ id: e?.id, ...v, siteAddressId: v.siteAddressId || null, itemId: e?.itemId ?? null }), { success: e ? "Equipment updated" : "Equipment registered" });
    if (r) onSaved(r.id);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={e ? `Edit ${e.name}` : "Register equipment"} description="A QR sticker is generated for every piece of equipment." className="w-[min(94vw,640px)]">
        <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
          <Field label="Customer" required error={errors.customerId} className="col-span-2"><Combobox value={v.customerId} onChange={(id) => setV((p) => ({ ...p, customerId: id, siteAddressId: customers.find((c) => c.id === id)?.addresses.find((a) => a.isDefaultShipping)?.id ?? "" }))} options={customers.map((c) => ({ value: c.id, label: c.name, hint: c.code }))} aria-label="Customer" placeholder="Search customer…" invalid={!!errors.customerId} disabled={!!e} /></Field>
          <Field label="Site"><NativeSelect value={v.siteAddressId} onChange={set("siteAddressId")} disabled={!v.customerId}><option value="">—</option>{sites.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}</NativeSelect></Field>
          <Field label="Kind"><NativeSelect value={v.kind} onChange={set("kind")}>{Object.entries(EQUIPMENT_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
          <Field label="Name" htmlFor="e-name" required error={errors.name} className="col-span-2"><Input id="e-name" value={v.name} onChange={set("name")} placeholder="T2 · 50 MVA 132/33 kV" /></Field>
          <Field label="Serial no." htmlFor="e-sr"><Input id="e-sr" value={v.serialNo} onChange={set("serialNo")} className="font-mono" /></Field>
          <Field label="Make" htmlFor="e-make"><Input id="e-make" value={v.make} onChange={set("make")} /></Field>
          <Field label="Rating (kVA)" htmlFor="e-kva" error={errors.ratingKva}><Input id="e-kva" value={v.ratingKva} onChange={set("ratingKva")} inputMode="numeric" /></Field>
          <Field label="Voltage class" htmlFor="e-kv"><Input id="e-kv" value={v.voltageClass} onChange={set("voltageClass")} placeholder="132/33 kV" /></Field>
          <Field label="Oil quantity (L)" htmlFor="e-oil" error={errors.oilQtyLtr}><Input id="e-oil" value={v.oilQtyLtr} onChange={set("oilQtyLtr")} inputMode="numeric" /></Field>
          <Field label="Year of manufacture" htmlFor="e-year" error={errors.yearOfMfg}><Input id="e-year" value={v.yearOfMfg} onChange={set("yearOfMfg")} inputMode="numeric" /></Field>
          <Field label="Commissioned on" htmlFor="e-comm"><Input id="e-comm" type="date" value={v.commissionedOn} onChange={set("commissionedOn")} /></Field>
          <Field label="Warranty until" htmlFor="e-warr" error={errors.warrantyUntil}><Input id="e-warr" type="date" value={v.warrantyUntil} onChange={set("warrantyUntil")} /></Field>
          <div className="col-span-2 flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{e ? "Save" : "Register"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
