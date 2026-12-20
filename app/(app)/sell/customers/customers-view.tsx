"use client";
import type { Customer360 } from "@/server/queries/insights";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Building2, FilePlus2, MapPin, Pencil, Phone, Plus, Mail, Upload } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { Dialog, SheetContent, Tabs, TabsContent, TabsList, TabsTrigger, Switch } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/empty-state";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { CustomerForm } from "@/components/masters/customer-form";
import { CUSTOMER_TYPE_LABEL, type CustomerInput } from "@/lib/schemas/masters";
import { DOC_LABEL } from "@/lib/config";
import { statusLabel } from "@/lib/doc-status";
import { formatDate, formatINR } from "@/lib/format";
import { setMasterActive } from "@/server/actions/masters";
import type { AttachmentRow, LogRow } from "@/server/queries/record";

type Addr = CustomerInput["addresses"][number] & { id: string };
type Contact = NonNullable<CustomerInput["contacts"]>[number] & { id: string };
function Customer360Panel({ d }: { d: Customer360 }) {
  const tile = (label: string, value: string, sub?: string, danger?: boolean) => (
    <div className="rounded-md border border-border px-3 py-2"><p className="text-xs text-muted">{label}</p><p className={`num font-mono text-sm font-semibold ${danger ? "text-danger" : ""}`}>{value}</p>{sub && <p className="text-xs text-subtle">{sub}</p>}</div>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tile("Sales, last 12 months", formatINR(d.last12, 0), `Lifetime ${formatINR(d.lifetime, 0)}`)}
        {tile("Outstanding", formatINR(d.outstanding, 0), d.overdue > 0 ? `${formatINR(d.overdue, 0)} overdue` : "Nothing overdue", d.overdue > 0)}
        {tile("Last payment", d.lastReceipt ? formatINR(d.lastReceipt.amount, 0) : "—", d.lastReceipt ? formatDate(d.lastReceipt.date) : undefined)}
        {tile("Machines on hire", String(d.activeRentals))}
        {tile("Service calls", `${d.openCalls} open`, `${d.totalCalls} in total`)}
        {tile("Portal logins", String(d.portalUsers), `${d.openQuotes} quote(s) awaiting reply`)}
      </div>
      <div>
        <p className="mb-1 text-xs font-medium text-muted">Equipment ({d.equipment.length})</p>
        {d.equipment.length === 0 ? <p className="text-sm text-muted">No equipment recorded.</p> : (
          <ul className="space-y-1 text-sm">{d.equipment.map((e) => (
            <li key={e.id} className="flex items-center gap-2">
              <Link className="truncate hover:underline" href={`/serve/equipment?id=${e.id}`}>{e.name}</Link>
              {e.serialNo && <Link className="font-mono text-xs text-info hover:underline" href={`/insights/machines?serial=${encodeURIComponent(e.serialNo)}`}>{e.serialNo}</Link>}
              {e.oilVerdict && e.oilVerdict !== "PASS" && <span className={`text-xs ${e.oilVerdict === "FAIL" ? "text-danger" : "text-accent-text"}`}>oil {e.oilVerdict.toLowerCase()}</span>}
            </li>
          ))}</ul>
        )}
      </div>
      {d.amcs.length > 0 && <p className="text-sm">Active AMC: {d.amcs.map((a) => <Link key={a.id} className="mr-2 font-mono text-xs text-info hover:underline" href={`/serve/amc?id=${a.id}`}>{a.docNo} (to {formatDate(a.endDate)})</Link>)}</p>}
    </div>
  );
}

export type CustomerRow = {
  id: string; code: string; name: string; type: string; pan: string; phone: string; email: string; website: string;
  paymentTermsDays: number; creditLimit: string; openingBalance: string; priceListId: string; priceListName: string; salespersonId: string; notes: string; isActive: boolean;
  gstin: string; city: string; state: string; openSoValue: string; addresses: Addr[]; contacts: Contact[];
};
type DocRow = { id: string; type: string; no: string; date: string; status: string; total: string; href: string };

export function CustomersView(props: {
  customers: CustomerRow[]; priceLists: { id: string; name: string }[]; salespeople: { id: string; name: string }[];
  canCreate: boolean; canEdit: boolean; canQuote: boolean; logs: LogRow[]; attachments: AttachmentRow[]; docs: DocRow[]; c360: Customer360 | null;
}) {
  const { customers, canCreate, canEdit } = props;
  const router = useRouter();
  const params = useSearchParams();
  const { selectedId, select } = useSplitSelection();
  const [editing, setEditing] = React.useState<CustomerRow | "new" | null>(params.get("new") === "1" && canCreate ? "new" : null);
  const [showInactive, setShowInactive] = React.useState(false);
  const selected = customers.find((c) => c.id === selectedId) ?? null;
  const data = React.useMemo(() => customers.filter((c) => showInactive || c.isActive), [customers, showInactive]);

  const columns = React.useMemo<ColumnDef<CustomerRow, unknown>[]>(() => [
    { accessorKey: "code", header: "Code", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "name", header: "Customer", cell: ({ row }) => <span className="truncate font-medium">{row.original.name}</span> },
    { accessorKey: "gstin", header: "GSTIN", size: 170, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue() || "—")}</span> },
    { accessorKey: "city", header: "City", size: 130, cell: ({ row }) => <span className="text-muted">{row.original.city}</span> },
    { accessorKey: "type", header: "Type", size: 140, cell: ({ getValue }) => CUSTOMER_TYPE_LABEL[String(getValue())] },
    { accessorKey: "openSoValue", header: "Open orders", size: 140, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} muted={getValue() === "0"} /> },
    { accessorKey: "isActive", header: "Status", size: 100, cell: ({ getValue }) => <StatusPill status={getValue() ? "Active" : "Inactive"} /> },
  ], []);

  const toInput = (c: CustomerRow): CustomerInput => ({
    id: c.id, name: c.name, type: c.type as CustomerInput["type"], pan: c.pan, phone: c.phone, email: c.email, website: c.website,
    paymentTermsDays: c.paymentTermsDays, creditLimit: c.creditLimit, openingBalance: c.openingBalance, priceListId: c.priceListId, salespersonId: c.salespersonId, notes: c.notes,
    addresses: c.addresses, contacts: c.contacts,
  });

  return (
    <>
      <PageHeader
        title="Customers"
        description="Utilities, OEMs, EPCs and plants. One customer can hold a GSTIN for each state it is billed in."
        actions={<>
          {canCreate && <Button asChild variant="outline"><Link href="/settings/import?type=customers"><Upload /> Import</Link></Button>}
          {canCreate && <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New customer</Button>}
        </>}
      />
      <SplitView
        list={
          <DataTable
            data={data}
            columns={columns}
            getRowId={(c) => c.id}
            selectedId={selectedId}
            onSelect={(c) => select(c.id)}
            searchPlaceholder="Filter by name, code, GSTIN, city…"
            exportFileName="customers"
            toolbar={<label className="flex items-center gap-2 text-xs text-muted"><Switch checked={showInactive} onCheckedChange={setShowInactive} aria-label="Show inactive" /> Show inactive</label>}
            emptyState={<EmptyState icon={Building2} title="No customers yet" description="Add your first customer, or import your customer list from STERP / Excel." actions={canCreate ? <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New customer</Button> : undefined} />}
          />
        }
        detailTitle={selected && <span className="flex items-center gap-2"><span className="font-mono text-xs text-muted">{selected.code}</span>{selected.name}</span>}
        detail={selected && (
          <CustomerDetail key={selected.id} c={selected} {...props} onEdit={() => setEditing(selected)}
            onToggle={async (v) => {
              const r = await setMasterActive("customer", selected.id, v);
              if (r.ok) toast.success(v ? "Customer re-activated" : "Customer deactivated", { action: { label: "Undo", onClick: () => void setMasterActive("customer", selected.id, !v).then(() => router.refresh()) } });
              else toast.error(r.error);
              router.refresh();
            }}
          />
        )}
      />
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent title={editing === null || editing === "new" ? "New customer" : `Edit ${editing.name}`} className="w-[min(100vw,760px)]">
          {editing !== null && (
            <CustomerForm
              key={editing === "new" ? "new" : editing.id}
              initial={editing === "new" ? undefined : toInput(editing)}
              priceLists={props.priceLists}
              salespeople={props.salespeople}
              onCancel={() => setEditing(null)}
              onSaved={(id) => { setEditing(null); select(id); router.refresh(); }}
            />
          )}
        </SheetContent>
      </Dialog>
    </>
  );
}

function CustomerDetail({ c, canEdit, canQuote, logs, attachments, docs, salespeople, c360, onEdit, onToggle }: {
  c: CustomerRow; canEdit: boolean; canQuote: boolean; logs: LogRow[]; attachments: AttachmentRow[]; docs: DocRow[]; c360: Customer360 | null; salespeople: { id: string; name: string }[];
  onEdit: () => void; onToggle: (v: boolean) => void;
}) {
  const exposure = Number(c.openingBalance) + Number(c.openSoValue);
  const limit = Number(c.creditLimit);
  const over = limit > 0 && exposure > limit;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{CUSTOMER_TYPE_LABEL[c.type]}</Badge>
        <StatusPill status={c.isActive ? "Active" : "Inactive"} />
        {over && <Badge tone="danger">Over credit limit</Badge>}
        <div className="ml-auto flex gap-2">
          {canQuote && c.isActive && <Button size="sm" variant="primary" asChild><Link href={`/sell/quotations/new?customer=${c.id}`}><FilePlus2 /> New quotation</Link></Button>}
          {canEdit && <Button size="sm" variant="outline" onClick={onEdit}><Pencil /> Edit</Button>}
        </div>
      </div>
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {c360 && <TabsTrigger value="360">360°</TabsTrigger>}
          <TabsTrigger value="docs">Documents ({docs.length})</TabsTrigger>
          <TabsTrigger value="files">Files ({attachments.length})</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-5 pt-4">
          <DL items={[
            ["PAN", <span key="p" className="font-mono">{c.pan || "—"}</span>],
            ["Payment terms", `${c.paymentTermsDays} days`],
            ["Credit limit", limit > 0 ? formatINR(c.creditLimit) : "No limit"],
            ["Exposure (opening + open orders)", <span key="e" className={over ? "font-mono text-danger" : "font-mono"}>{formatINR(exposure)}</span>],
            ["Price list", c.priceListName || "Default"],
            ["Salesperson", salespeople.find((s) => s.id === c.salespersonId)?.name ?? "—"],
          ]} />
          <div>
            <SectionTitle>Addresses</SectionTitle>
            <ul className="space-y-2">
              {c.addresses.map((a) => (
                <li key={a.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <MapPin className="size-3.5 text-subtle" /><span className="font-medium">{a.label}</span>
                    {a.isDefaultBilling && <Badge tone="info">Billing</Badge>}
                    {a.isDefaultShipping && <Badge>Delivery</Badge>}
                    {a.kind === "SITE" && <Badge>Site</Badge>}
                    {a.gstin && <span className="ml-auto font-mono text-xs">{a.gstin}</span>}
                  </div>
                  <p className="mt-1 text-muted">{[a.line1, a.line2, a.city, `${a.state} ${a.pincode}`].filter(Boolean).join(", ")}</p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <SectionTitle>Contacts</SectionTitle>
            {c.contacts.length === 0 ? <p className="text-sm text-muted">No contacts.</p> : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {c.contacts.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                    <span className="font-medium">{p.name}{p.isPrimary && <span className="ml-1 text-xs text-subtle">(main)</span>}</span>
                    {p.designation && <span className="text-muted">{p.designation}</span>}
                    {p.phone && <a href={`tel:${p.phone}`} className="flex items-center gap-1 text-muted hover:text-foreground"><Phone className="size-3" />{p.phone}</a>}
                    {p.email && <a href={`mailto:${p.email}`} className="flex items-center gap-1 text-muted hover:text-foreground"><Mail className="size-3" />{p.email}</a>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {c.notes && <div><SectionTitle>Notes</SectionTitle><p className="whitespace-pre-wrap text-sm text-muted">{c.notes}</p></div>}
          {canEdit && (
            <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
              <span>Active<span className="block text-xs text-muted">Inactive customers cannot be picked on new documents. History is kept.</span></span>
              <Switch checked={c.isActive} onCheckedChange={onToggle} aria-label="Customer active" />
            </label>
          )}
        </TabsContent>
        {c360 && <TabsContent value="360" className="pt-4"><Customer360Panel d={c360} /></TabsContent>}
        <TabsContent value="docs" className="pt-4">
          {docs.length === 0 ? <p className="text-sm text-muted">No documents yet.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {docs.map((d) => (
                <li key={d.id}>
                  <Link href={d.href} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
                    <span className="w-28 text-xs text-muted">{DOC_LABEL[d.type]}</span>
                    <span className="font-mono text-xs">{d.no}</span>
                    <span className="font-mono text-xs text-subtle">{formatDate(d.date)}</span>
                    <StatusPill status={statusLabel(d.type, d.status)} className="ml-auto" />
                    <Amount value={d.total} className="w-32" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="files" className="pt-4"><Attachments entity="Customer" entityId={c.id} items={attachments} canEdit={canEdit} /></TabsContent>
        <TabsContent value="history" className="pt-4"><HistoryList logs={logs} /></TabsContent>
      </Tabs>
    </div>
  );
}
