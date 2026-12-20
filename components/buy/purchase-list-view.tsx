"use client";
import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ExternalLink, ShoppingCart, Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { PurchaseDocView } from "./purchase-doc-view";
import { ScanBillDialog } from "./scan-bill-dialog";
import type { ComboOption } from "@/components/ui/combobox";
import { PURCHASE_LABEL, PURCHASE_ROUTE, purchaseStatusLabel, type PurchaseDocType } from "@/lib/purchase";
import { formatDate, formatINRCompact } from "@/lib/format";
import type { PurchaseListRow, PurchaseViewData } from "@/server/queries/buy";
import { cn } from "@/lib/utils";

const TITLES: Record<PurchaseDocType, { title: string; description: string; empty: string; filter: string }> = {
  IND: { title: "Purchase indents", description: "Material requests from production, MRP and reorder levels. Approve, then ask vendors for quotes or order directly.", empty: "Raise an indent, or create one from the MRP run.", filter: "Filter by number, source…" },
  RFQ: { title: "RFQs & quotes", description: "Requests for quotation to several vendors. Enter their rates side by side, then award each line to a vendor — one PO per vendor.", empty: "Create an RFQ from an approved indent.", filter: "Filter by number…" },
  PO: { title: "Purchase orders", description: "Orders to vendors. Orders above the approval limit go to the owner. Receive goods against them with a GRN.", empty: "Create a purchase order from an indent, an RFQ award, or from scratch.", filter: "Filter by number, vendor…" },
  GRN: { title: "Goods receipts", description: "Goods received at the gate. Posting moves stock in at the PO rate; raw and bought-out items go to incoming QC.", empty: "Receive goods against an approved purchase order.", filter: "Filter by number, vendor, challan…" },
  BILL: { title: "Purchase bills", description: "Vendor invoices checked against the PO rate and the quantity received (3-way match). TDS is worked out from the vendor's section.", empty: "Book a bill from a GRN, or from a PO for services.", filter: "Filter by number, vendor, invoice…" },
};

type F = { key: string; label: string; match: (r: PurchaseListRow) => boolean };
const FILTERS: Record<PurchaseDocType, F[]> = {
  IND: [
    { key: "open", label: "Open", match: (r) => ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PARTIALLY_CONVERTED"].includes(r.status) },
    { key: "pending", label: "Pending approval", match: (r) => r.status === "PENDING_APPROVAL" },
    { key: "mrp", label: "From MRP", match: (r) => r.source === "MRP" },
    { key: "done", label: "Ordered / closed", match: (r) => ["CONVERTED", "CLOSED"].includes(r.status) },
    { key: "all", label: "All", match: () => true },
  ],
  RFQ: [
    { key: "open", label: "Open", match: (r) => ["DRAFT", "APPROVED", "SENT"].includes(r.status) },
    { key: "sent", label: "Waiting for quotes", match: (r) => r.status === "SENT" },
    { key: "done", label: "Awarded", match: (r) => ["CONVERTED", "CLOSED"].includes(r.status) },
    { key: "all", label: "All", match: () => true },
  ],
  PO: [
    { key: "open", label: "Open", match: (r) => ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(r.status) },
    { key: "pending", label: "Pending approval", match: (r) => r.status === "PENDING_APPROVAL" },
    { key: "receive", label: "To receive", match: (r) => ["APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(r.status) },
    { key: "done", label: "Received / closed", match: (r) => ["CONVERTED", "CLOSED"].includes(r.status) },
    { key: "all", label: "All", match: () => true },
  ],
  GRN: [
    { key: "open", label: "Drafts & posted", match: (r) => r.status !== "CANCELLED" },
    { key: "draft", label: "Drafts", match: (r) => r.status === "DRAFT" },
    { key: "bill", label: "To bill", match: (r) => ["APPROVED", "PARTIALLY_CONVERTED"].includes(r.status) },
    { key: "all", label: "All", match: () => true },
  ],
  BILL: [
    { key: "open", label: "Unpaid", match: (r) => r.status !== "CANCELLED" && Number(r.balance ?? 1) > 0 },
    { key: "mismatch", label: "Match issues", match: (r) => r.matchStatus === "MISMATCH" || r.status === "PENDING_APPROVAL" },
    { key: "overdue", label: "Overdue", match: (r) => r.status === "APPROVED" && Number(r.balance ?? 0) > 0 && !!r.dueDate && r.dueDate < new Date().toISOString().slice(0, 10) },
    { key: "all", label: "All", match: () => true },
  ],
};

export function PurchaseListView({ type, rows, preview, canCreate, scanVendors }: { type: PurchaseDocType; rows: PurchaseListRow[]; preview: PurchaseViewData | null; canCreate: boolean; scanVendors?: ComboOption[] }) {
  const { selectedId, select } = useSplitSelection();
  const filters = FILTERS[type];
  const [filter, setFilter] = React.useState(filters[0]!.key);
  const f = filters.find((x) => x.key === filter) ?? filters[0]!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const t = TITLES[type];
  const base = PURCHASE_ROUTE[type];
  const today = new Date().toISOString().slice(0, 10);

  const columns = React.useMemo<ColumnDef<PurchaseListRow, unknown>[]>(() => {
    const c: ColumnDef<PurchaseListRow, unknown>[] = [
      { accessorKey: "docNo", header: "Number", size: 150, cell: ({ row }) => <span className="flex items-center gap-1.5"><span className="font-mono text-xs">{row.original.docNo}</span>{row.original.isAiDrafted && <span title="Drafted with the AI assistant" className="rounded bg-info/15 px-1 text-[10px] font-medium text-info">AI</span>}</span> },
      { accessorKey: "docDate", header: "Date", size: 105, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    ];
    if (type !== "IND") c.push({ accessorKey: "vendorName", header: type === "RFQ" ? "Vendors" : "Vendor", cell: ({ getValue }) => <span className="truncate font-medium">{String(getValue())}</span> });
    if (type === "IND") c.push({ accessorKey: "source", header: "Source", size: 100, cell: ({ getValue }) => <span className="text-muted">{({ MANUAL: "Manual", MRP: "MRP", REORDER: "Reorder" } as Record<string, string>)[String(getValue())]}</span> });
    if (type === "IND" || type === "RFQ" || type === "PO") c.push({ accessorKey: "requiredBy", header: "Needed by", size: 110, cell: ({ row }) => { const v = row.original.requiredBy; const late = v && v < today && !["CONVERTED", "CLOSED", "CANCELLED"].includes(row.original.status); return v ? <span className={cn("font-mono text-xs", late && "text-danger")}>{formatDate(v)}</span> : <span className="text-subtle">—</span>; } });
    if (type === "IND" || type === "RFQ") c.push({ accessorKey: "lineCount", header: "Lines", size: 70, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> });
    if (type === "GRN") c.push({ accessorKey: "locationName", header: "Received into", size: 150, cell: ({ getValue }) => <span className="text-muted">{String(getValue())}</span> });
    if (type === "BILL") {
      c.push({ accessorKey: "vendorInvoiceNo", header: "Vendor invoice", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> });
      c.push({ accessorKey: "matchStatus", header: "Match", size: 110, cell: ({ getValue }) => getValue() ? <StatusPill status={({ MATCHED: "Matched", MISMATCH: "Mismatch", OVERRIDDEN: "Overridden", DIRECT: "Direct" } as Record<string, string>)[String(getValue())] ?? String(getValue())} /> : null });
      c.push({ accessorKey: "dueDate", header: "Due", size: 105, cell: ({ row }) => { const v = row.original.dueDate; const late = v && v < today && Number(row.original.balance ?? 0) > 0; return <span className={cn("font-mono text-xs", late && "text-danger")}>{v ? formatDate(v) : "—"}</span>; } });
    }
    if (type !== "IND" && type !== "RFQ") c.push({ accessorKey: "grandTotal", header: "Value", size: 130, meta: { align: "right" }, cell: ({ getValue }) => getValue() == null ? <span className="text-subtle">—</span> : <Amount value={String(getValue())} /> });
    if (type === "BILL") c.push({ accessorKey: "balance", header: "Balance", size: 120, meta: { align: "right" }, cell: ({ getValue }) => getValue() == null ? null : <Amount value={String(getValue())} muted={Number(getValue()) === 0} /> });
    c.push({ accessorKey: "status", header: "Status", size: 140, cell: ({ getValue }) => <StatusPill status={purchaseStatusLabel(type, String(getValue()))} /> });
    return c;
  }, [type, today]);

  const openValue = rows.filter(filters[0]!.match).reduce((s, r) => s + Number(type === "BILL" ? (r.balance ?? 0) : (r.grandTotal ?? 0)), 0);
  const newBtn = canCreate && type !== "RFQ" && type !== "GRN" ? <Button variant={type === "PO" || type === "IND" ? "primary" : "outline"} asChild><Link href={`${base}/new`}><Plus /> New {PURCHASE_LABEL[type].toLowerCase()}</Link></Button> : undefined;

  return (
    <>
      <PageHeader title={t.title} description={t.description} actions={scanVendors ? <div className="flex gap-2"><React.Suspense><ScanBillDialog vendors={scanVendors} /></React.Suspense>{newBtn}</div> : newBtn} />
      <SplitView
        list={
          <DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder={t.filter} exportFileName={t.title.toLowerCase().replace(/[^a-z]+/g, "-")}
            toolbar={
              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Status filter">
                {filters.map((x) => {
                  const n = rows.filter(x.match).length;
                  return <button key={x.key} type="button" role="radio" aria-checked={filter === x.key} onClick={() => setFilter(x.key)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", filter === x.key ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{x.label} <span className="font-mono text-subtle">{n}</span></button>;
                })}
                {(type === "PO" || type === "BILL") && rows.some((r) => r.grandTotal != null) && <span className="ml-2 font-mono text-xs text-subtle">{type === "BILL" ? "payable" : "open"} {formatINRCompact(openValue)}</span>}
              </div>
            }
            emptyState={<EmptyState icon={ShoppingCart} title={`No ${t.title.toLowerCase()} here`} description={t.empty} actions={newBtn} />}
          />
        }
        detailTitle={preview && <span className="flex items-center gap-2"><span className="font-mono">{preview.doc.docNo}</span><Link href={`${base}/${preview.doc.id}`} className="ml-1 inline-flex items-center gap-1 text-xs font-normal text-info hover:underline">Open full page <ExternalLink className="size-3" /></Link></span>}
        detail={preview && preview.doc.id === selectedId ? <PurchaseDocView key={preview.doc.id} data={preview} /> : null}
      />
    </>
  );
}
