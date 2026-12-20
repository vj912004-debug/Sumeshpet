"use client";
import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ExternalLink, FileText, Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { EnquiryQuoteDialog } from "./enquiry-quote-dialog";
import type { ComboOption } from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { DocView } from "./doc-view";
import { statusLabel, type SalesDocType } from "@/lib/doc-status";
import { DOC_LABEL, DOC_ROUTE, KIND_LABEL } from "@/lib/config";
import { formatDate, formatINRCompact } from "@/lib/format";
import type { DocListRow, loadDocView } from "@/server/queries/sales-docs";
import { cn } from "@/lib/utils";

const TITLES: Record<SalesDocType, { title: string; description: string; empty: string }> = {
  QTN: { title: "Quotations", description: "Offers for machines, services and rentals. Submit for approval, send, then convert to a customer PO, proforma or sales order.", empty: "Create a quotation from a lead, a customer, or from scratch." },
  CPO: { title: "Customer POs", description: "Purchase orders received from customers, recorded against the quotation they accept.", empty: "Record a customer PO by converting an approved quotation." },
  PI: { title: "Proforma invoices", description: "Proformas for advance payment before an order is executed.", empty: "Convert a quotation or customer PO into a proforma." },
  SO: { title: "Sales orders", description: "Confirmed orders with their payment plan. Credit limits are checked when an order is submitted.", empty: "Convert a quotation, customer PO or proforma into a sales order." },
  TI: { title: "Tax invoices", description: "Machine invoices from dispatch (with e-invoice and e-way bill), service invoices and rental invoices from the billing run.", empty: "Create an invoice from a sales order at dispatch, an approved service quotation, or run rental invoicing." },
  CN: { title: "Credit notes", description: "Credit notes against posted invoices: returns, rate differences, or an invoice that can no longer be cancelled.", empty: "Raise a credit note from a posted tax invoice." },
};
const FILTERS: { key: string; label: string; match: (s: string) => boolean }[] = [
  { key: "open", label: "Open", match: (s) => ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(s) },
  { key: "draft", label: "Drafts", match: (s) => s === "DRAFT" },
  { key: "pending", label: "Pending approval", match: (s) => s === "PENDING_APPROVAL" },
  { key: "done", label: "Converted / closed", match: (s) => ["CONVERTED", "CLOSED"].includes(s) },
  { key: "lost", label: "Lost / cancelled", match: (s) => ["LOST", "CANCELLED"].includes(s) },
  { key: "all", label: "All", match: (s) => s !== "REVISED" },
];

const TI_FILTERS: typeof FILTERS = [
  { key: "open", label: "Drafts & posted", match: (s) => ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT"].includes(s) },
  { key: "draft", label: "Drafts to post", match: (s) => s === "DRAFT" },
  { key: "posted", label: "Posted", match: (s) => ["APPROVED", "SENT"].includes(s) },
  { key: "lost", label: "Cancelled", match: (s) => s === "CANCELLED" },
  { key: "all", label: "All", match: () => true },
];

export function DocListView({ type, rows, preview, canCreate, enquiryCustomers }: { type: SalesDocType; rows: DocListRow[]; preview: Awaited<ReturnType<typeof loadDocView>>; canCreate: boolean; enquiryCustomers?: ComboOption[] }) {
  const { selectedId, select } = useSplitSelection();
  const filters = type === "TI" || type === "CN" ? TI_FILTERS : FILTERS;
  const [filter, setFilter] = React.useState(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("status") === "DRAFT" ? "draft" : "open"));
  const f = filters.find((x) => x.key === filter) ?? filters[0]!;
  const data = React.useMemo(() => rows.filter((r) => f.match(r.status)), [rows, f]);
  const t = TITLES[type];
  const base = DOC_ROUTE[type]!;

  const columns = React.useMemo<ColumnDef<DocListRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Number", size: 170, cell: ({ row }) => <span className="flex items-center gap-1.5"><span className="font-mono text-xs">{row.original.docNo}</span>{row.original.isAiDrafted && <span title="Drafted with the AI assistant" className="rounded bg-info/15 px-1 text-[10px] font-medium text-info">AI</span>}</span> },
    { accessorKey: "docDate", header: "Date", size: 105, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="truncate"><span className="font-medium">{row.original.customerName}</span>{row.original.city && <span className="text-muted"> · {row.original.city}</span>}</span> },
    ...(type === "QTN"
      ? [{ accessorKey: "validUntil", header: "Valid until", size: 110, cell: ({ row }) => { const v = row.original.validUntil; const expired = v && v < new Date().toISOString().slice(0, 10) && ["APPROVED", "SENT"].includes(row.original.status); return v ? <span className={cn("font-mono text-xs", expired && "text-danger")}>{formatDate(v)}</span> : null; } } as ColumnDef<DocListRow, unknown>]
      : [{ accessorKey: "customerPoNo", header: "Customer PO", size: 140, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue() || "—")}</span> } as ColumnDef<DocListRow, unknown>]),
    { accessorKey: "kind", header: "Type", size: 110, cell: ({ getValue }) => <span className="text-muted">{KIND_LABEL[String(getValue())]}</span> },
    { accessorKey: "grandTotal", header: "Value", size: 140, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    ...(type === "TI" ? [
      { accessorKey: "balance", header: "Balance", size: 130, meta: { align: "right" }, cell: ({ row }) => ["APPROVED", "SENT"].includes(row.original.status) ? <span className={cn(row.original.overdue && "text-danger")}><Amount value={row.original.balance} /></span> : null } as ColumnDef<DocListRow, unknown>,
      { accessorKey: "einvoiceStatus", header: "IRN", size: 110, cell: ({ getValue }) => { const v = getValue() as string | null; return v && v !== "NOT_REQUIRED" ? <StatusPill status={v === "GENERATED" ? "Generated" : v === "FAILED" ? "Failed" : v === "CANCELLED" ? "Cancelled" : "Pending"} /> : null; } } as ColumnDef<DocListRow, unknown>,
    ] : []),
    { accessorKey: "status", header: "Status", size: 150, cell: ({ getValue }) => <StatusPill status={statusLabel(type, String(getValue()))} /> },
    { accessorKey: "salesperson", header: "Owner", size: 120, cell: ({ getValue }) => <span className="text-muted">{String(getValue())}</span> },
  ], [type]);

  const openValue = rows.filter((r) => filters[0]!.match(r.status)).reduce((s, r) => s + Number(r.grandTotal), 0);

  return (
    <>
      <PageHeader title={t.title} description={t.description} actions={canCreate && type === "QTN" ? <div className="flex gap-2">{enquiryCustomers && <React.Suspense><EnquiryQuoteDialog customers={enquiryCustomers} /></React.Suspense>}<Button variant="primary" asChild><Link href={`${base}/new`}><Plus /> New quotation</Link></Button></div> : canCreate ? <Button variant="outline" asChild><Link href={`${base}/new`}><Plus /> New {DOC_LABEL[type]?.toLowerCase()}</Link></Button> : undefined} />
      <SplitView
        list={
          <DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by number, customer, PO…" exportFileName={t.title.toLowerCase().replace(/ /g, "-")}
            toolbar={
              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Status filter">
                {filters.map((x) => {
                  const n = rows.filter((r) => x.match(r.status)).length;
                  return <button key={x.key} type="button" role="radio" aria-checked={filter === x.key} onClick={() => setFilter(x.key)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", filter === x.key ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{x.label} <span className="font-mono text-subtle">{n}</span></button>;
                })}
                <span className="ml-2 font-mono text-xs text-subtle">open {formatINRCompact(openValue)}</span>
              </div>
            }
            emptyState={<EmptyState icon={FileText} title={`No ${t.title.toLowerCase()} here`} description={t.empty} actions={canCreate ? <Button variant="primary" asChild><Link href={`${base}/new`}><Plus /> New {DOC_LABEL[type]?.toLowerCase()}</Link></Button> : undefined} />}
          />
        }
        detailTitle={preview && <span className="flex items-center gap-2"><span className="font-mono">{preview.doc.docNo}</span><Link href={`${base}/${preview.doc.id}`} className="ml-1 inline-flex items-center gap-1 text-xs font-normal text-info hover:underline">Open full page <ExternalLink className="size-3" /></Link></span>}
        detail={preview && preview.doc.id === selectedId ? <DocView key={preview.doc.id} data={preview} /> : null}
      />
    </>
  );
}
