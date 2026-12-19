"use client";
import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ExternalLink, FileSignature, Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { ContractView } from "./contract-view";
import { CONTRACT_STATUS_LABEL } from "@/lib/rent-serve";
import { formatDate } from "@/lib/format";
import type { ContractDetail, ContractRow } from "@/server/queries/rent";
import { cn } from "@/lib/utils";

const FILTERS: { key: string; label: string; match: (r: ContractRow) => boolean }[] = [
  { key: "open", label: "Open", match: (r) => ["DRAFT", "CONFIRMED", "ACTIVE"].includes(r.status) },
  { key: "draft", label: "Drafts", match: (r) => r.status === "DRAFT" },
  { key: "confirmed", label: "To dispatch", match: (r) => r.status === "CONFIRMED" },
  { key: "active", label: "On rent", match: (r) => r.status === "ACTIVE" },
  { key: "overdue", label: "Overdue returns", match: (r) => r.overdue },
  { key: "closed", label: "Closed", match: (r) => r.status === "CLOSED" },
  { key: "all", label: "All", match: () => true },
];

export function ContractList({ rows, preview, canCreate }: { rows: ContractRow[]; preview: ContractDetail | null; canCreate: boolean }) {
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("open");
  const f = FILTERS.find((x) => x.key === filter)!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const columns = React.useMemo<ColumnDef<ContractRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Contract", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="truncate"><span className="font-medium">{row.original.customerName}</span><span className="text-muted"> · {row.original.city}</span></span> },
    { accessorKey: "machines", header: "Machines", size: 170, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "startDate", header: "From", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    { accessorKey: "endDate", header: "To", size: 100, cell: ({ row }) => <span className={cn("font-mono text-xs", row.original.overdue && "font-semibold text-danger")}>{formatDate(row.original.endDate)}</span> },
    { accessorKey: "monthValue", header: "Rent / period", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { accessorKey: "billedUpTo", header: "Billed to", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs text-muted">{getValue() ? formatDate(String(getValue())) : "—"}</span> },
    { accessorKey: "status", header: "Status", size: 120, cell: ({ row }) => <StatusPill status={row.original.overdue ? "Overdue" : CONTRACT_STATUS_LABEL[row.original.status]!} /> },
  ], []);
  return (
    <>
      <PageHeader title="Rental contracts" description="From booking to dispatch, return and settlement. Rent is billed from dispatch to return; extensions are amendments." actions={canCreate ? <Button variant="primary" asChild><Link href="/rent/contracts/new"><Plus /> New contract</Link></Button> : undefined} />
      <SplitView
        list={<DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by number, customer, machine…" exportFileName="rental-contracts"
          toolbar={<div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Status filter">{FILTERS.map((x) => { const n = rows.filter(x.match).length; return <button key={x.key} type="button" role="radio" aria-checked={filter === x.key} onClick={() => setFilter(x.key)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", filter === x.key ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2", x.key === "overdue" && n > 0 && "text-danger")}>{x.label} <span className="font-mono text-subtle">{n}</span></button>; })}</div>}
          emptyState={<EmptyState icon={FileSignature} title="No rental contracts here" description="Create a contract from an approved rental quotation, from a free machine on the fleet board, or from scratch." actions={canCreate ? <Button variant="primary" asChild><Link href="/rent/contracts/new"><Plus /> New contract</Link></Button> : undefined} />} />}
        detailTitle={preview && <span className="flex items-center gap-2"><span className="font-mono">{preview.contract.docNo}</span><Link href={`/rent/contracts/${preview.contract.id}`} className="ml-1 inline-flex items-center gap-1 text-xs font-normal text-info hover:underline">Open full page <ExternalLink className="size-3" /></Link></span>}
        detail={preview && preview.contract.id === selectedId ? <ContractView key={preview.contract.id} data={preview} compact /> : null}
      />
    </>
  );
}
