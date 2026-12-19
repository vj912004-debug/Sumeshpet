"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Boxes, Pencil, Plus, Upload } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { NativeSelect } from "@/components/ui/input";
import { Dialog, SheetContent, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/empty-state";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { ItemForm } from "@/components/masters/item-form";
import { ITEM_TYPE_LABEL, ITEM_TYPES, type ItemInput } from "@/lib/schemas/masters";
import { formatINR, formatIndianNumber } from "@/lib/format";
import { setMasterActive } from "@/server/actions/masters";
import type { AttachmentRow, LogRow } from "@/server/queries/record";

export type ItemRow = {
  id: string; code: string; name: string; description: string; type: string; hsnSac: string; taxRateId: string; taxLabel: string; ratePct: string;
  uomId: string; uomCode: string; reorderLevel: string; salePrice: string; floorPrice: string; standardCost: string | null; lastPurchaseRate: string | null;
  capacityLph: number | null; stages: number | null; mounting: string; optionGroup: string; isConfigurable: boolean; isActive: boolean; prices: Record<string, string>;
};

const MOUNTING: Record<string, string> = { TROLLEY: "Trolley", SKID: "Skid", VEHICLE: "Vehicle mounted" };

export function ItemsView(props: {
  items: ItemRow[]; taxRates: { id: string; name: string }[]; uoms: { id: string; code: string; name: string }[]; priceLists: { id: string; name: string }[];
  showCost: boolean; canCreate: boolean; canEdit: boolean; logs: LogRow[]; attachments: AttachmentRow[];
}) {
  const { items, showCost, canCreate, canEdit } = props;
  const router = useRouter();
  const params = useSearchParams();
  const { selectedId, select } = useSplitSelection();
  const [editing, setEditing] = React.useState<ItemRow | "new" | null>(params.get("new") === "1" && canCreate ? "new" : null);
  const [typeFilter, setTypeFilter] = React.useState("");
  const [showInactive, setShowInactive] = React.useState(false);
  const selected = items.find((i) => i.id === selectedId) ?? null;
  const data = React.useMemo(() => items.filter((i) => (showInactive || i.isActive) && (!typeFilter || i.type === typeFilter)), [items, showInactive, typeFilter]);

  const columns = React.useMemo<ColumnDef<ItemRow, unknown>[]>(() => [
    { accessorKey: "code", header: "Code", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "name", header: "Item", cell: ({ row }) => <span className="truncate">{row.original.name}</span> },
    { accessorKey: "type", header: "Type", size: 140, cell: ({ getValue }) => <span className="text-muted">{ITEM_TYPE_LABEL[String(getValue())]}</span> },
    { accessorKey: "hsnSac", header: "HSN/SAC", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "ratePct", header: "GST", size: 70, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{Number(getValue())}%</span> },
    { accessorKey: "uomCode", header: "Unit", size: 70 },
    { accessorKey: "salePrice", header: "Sale price", size: 140, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    ...(showCost ? [{ accessorKey: "standardCost", header: "Std cost", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue() ?? "0")} muted /> } as ColumnDef<ItemRow, unknown>] : []),
  ], [showCost]);

  const toInput = (i: ItemRow): ItemInput => ({
    id: i.id, code: i.code, name: i.name, description: i.description, type: i.type as ItemInput["type"], hsnSac: i.hsnSac, taxRateId: i.taxRateId, uomId: i.uomId,
    reorderLevel: i.reorderLevel, standardCost: i.standardCost ?? "0", salePrice: i.salePrice, floorPrice: i.floorPrice,
    capacityLph: i.capacityLph ?? "", stages: i.stages ?? "", mounting: i.mounting, optionGroup: i.optionGroup, isConfigurable: i.isConfigurable, prices: i.prices,
  });

  return (
    <>
      <PageHeader
        title="Items"
        description="Machines, options, spares, consumables and services — with HSN/SAC, GST rate and price-list rates."
        actions={<>
          {canCreate && <Button asChild variant="outline"><Link href="/settings/import?type=items"><Upload /> Import</Link></Button>}
          {canCreate && <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New item</Button>}
        </>}
      />
      <SplitView
        list={
          <DataTable
            data={data} columns={columns} getRowId={(i) => i.id} selectedId={selectedId} onSelect={(i) => select(i.id)}
            searchPlaceholder="Filter by code, name, HSN…" exportFileName="items"
            toolbar={<>
              <NativeSelect aria-label="Item type" className="h-7 w-44 text-xs" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                <option value="">All types</option>{ITEM_TYPES.map((t) => <option key={t} value={t}>{ITEM_TYPE_LABEL[t]}</option>)}
              </NativeSelect>
              <label className="flex items-center gap-2 text-xs text-muted"><Switch checked={showInactive} onCheckedChange={setShowInactive} aria-label="Show inactive" /> Inactive</label>
            </>}
            emptyState={<EmptyState icon={Boxes} title="No items yet" description="Add machines, options and spares, or import your item master." actions={canCreate ? <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New item</Button> : undefined} />}
          />
        }
        detailTitle={selected && <span className="flex items-center gap-2"><span className="font-mono text-xs text-muted">{selected.code}</span>{selected.name}</span>}
        detail={selected && (
          <div key={selected.id} className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{ITEM_TYPE_LABEL[selected.type]}</Badge>
              <StatusPill status={selected.isActive ? "Active" : "Inactive"} />
              {selected.isConfigurable && <Badge tone="info">Configurator model</Badge>}
              {canEdit && <Button size="sm" variant="outline" className="ml-auto" onClick={() => setEditing(selected)}><Pencil /> Edit</Button>}
            </div>
            <Tabs defaultValue="overview">
              <TabsList><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="files">Files ({props.attachments.length})</TabsTrigger><TabsTrigger value="history">History</TabsTrigger></TabsList>
              <TabsContent value="overview" className="space-y-5 pt-4">
                {selected.description && <p className="whitespace-pre-wrap text-sm text-muted">{selected.description}</p>}
                <DL items={[
                  ["HSN / SAC", <span key="h" className="font-mono">{selected.hsnSac}</span>], ["GST", selected.taxLabel], ["Unit", selected.uomCode],
                  ["Base sale price", formatINR(selected.salePrice)], ["Floor price", Number(selected.floorPrice) ? formatINR(selected.floorPrice) : "None"],
                  ...(selected.standardCost !== null ? [["Standard cost", formatINR(selected.standardCost)] as [string, React.ReactNode]] : []),
                  ...(selected.lastPurchaseRate ? [["Last purchase rate", formatINR(selected.lastPurchaseRate)] as [string, React.ReactNode]] : []),
                  ...(selected.reorderLevel ? [["Reorder level", formatIndianNumber(selected.reorderLevel, 0)] as [string, React.ReactNode]] : []),
                ]} />
                {selected.capacityLph && <div><SectionTitle>Specification</SectionTitle><DL cols={3} items={[["Capacity", `${formatIndianNumber(selected.capacityLph, 0)} LPH`], ["Stages", selected.stages === 2 ? "Double" : "Single"], ["Mounting", MOUNTING[selected.mounting] ?? "—"]]} /></div>}
                {props.priceLists.length > 0 && (
                  <div><SectionTitle>Price lists</SectionTitle>
                    <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                      {props.priceLists.map((p) => <li key={p.id} className="flex justify-between px-3 py-2"><span>{p.name}</span>{selected.prices[p.id] ? <Amount value={selected.prices[p.id]!} /> : <span className="text-xs text-subtle">base price</span>}</li>)}
                    </ul>
                  </div>
                )}
                {canEdit && (
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
                    <span>Active<span className="block text-xs text-muted">Inactive items cannot be added to new documents.</span></span>
                    <Switch checked={selected.isActive} aria-label="Item active" onCheckedChange={async (v) => { const r = await setMasterActive("item", selected.id, v); if (r.ok) toast.success(v ? "Item activated" : "Item deactivated"); else toast.error(r.error); router.refresh(); }} />
                  </label>
                )}
              </TabsContent>
              <TabsContent value="files" className="pt-4"><Attachments entity="Item" entityId={selected.id} items={props.attachments} canEdit={canEdit} /></TabsContent>
              <TabsContent value="history" className="pt-4"><HistoryList logs={props.logs} /></TabsContent>
            </Tabs>
          </div>
        )}
      />
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent title={editing === null || editing === "new" ? "New item" : `Edit ${editing.code}`} className="w-[min(100vw,620px)]">
          {editing !== null && (
            <ItemForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? undefined : toInput(editing)} taxRates={props.taxRates} uoms={props.uoms} priceLists={props.priceLists} showCost={showCost}
              onCancel={() => setEditing(null)} onSaved={(id) => { setEditing(null); select(id); router.refresh(); }} />
          )}
        </SheetContent>
      </Dialog>
    </>
  );
}
