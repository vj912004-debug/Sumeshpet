"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Headset, Plus, Timer } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "./common";
import { CallView } from "./call-view";
import { NewCallDialog, type CallPrefill } from "./call-dialogs";
import { CALL_KIND_LABEL, CALL_STATUS_LABEL, COVERAGE_LABEL } from "@/lib/rent-serve";
import { PRIORITY_LABEL, SLA_LABEL, type Priority } from "@/lib/sla";
import { formatDate, formatDateTime } from "@/lib/format";
import type { CallDetail, CallRow, CustomerPick, EquipmentPick, OnHirePick } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

const OPEN = ["OPEN", "SCHEDULED", "IN_PROGRESS", "COMPLETED"];
const FILTERS: { key: string; label: string; match: (r: CallRow) => boolean }[] = [
  { key: "open", label: "Open", match: (r) => OPEN.includes(r.status) },
  { key: "unassigned", label: "To schedule", match: (r) => r.status === "OPEN" },
  { key: "sla", label: "SLA at risk", match: (r) => OPEN.includes(r.status) && (r.sla === "BREACHED" || r.sla === "AT_RISK") },
  { key: "done", label: "Work done", match: (r) => r.status === "COMPLETED" },
  { key: "chargeable", label: "Chargeable", match: (r) => OPEN.includes(r.status) && r.coverage === "CHARGEABLE" },
  { key: "closed", label: "Closed", match: (r) => r.status === "CLOSED" },
  { key: "all", label: "All", match: () => true },
];

export function CallList({ rows, preview, customers, equipment, onHire, canCreate, prefill }: {
  rows: CallRow[]; preview: CallDetail | null; customers: CustomerPick; equipment: EquipmentPick; onHire: OnHirePick; canCreate: boolean; prefill: CallPrefill | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("open");
  const [newOpen, setNewOpen] = React.useState(!!prefill && canCreate);
  const f = FILTERS.find((x) => x.key === filter)!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const saved = React.useRef(false);
  const closeNew = (o: boolean) => {
    setNewOpen(o);
    if (!o && !saved.current && params.get("new")) router.replace("/serve/calls");
  };
  const columns = React.useMemo<ColumnDef<CallRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Call", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="block truncate"><span className="font-medium">{row.original.customerName}</span><span className="text-muted"> · {row.original.siteCity}</span><span className="block truncate text-xs text-muted">{row.original.subject}</span></span> },
    { accessorKey: "kind", header: "Work", size: 140, cell: ({ getValue }) => <span className="text-xs">{CALL_KIND_LABEL[String(getValue())]}</span> },
    { accessorKey: "priority", header: "Priority", size: 90, cell: ({ getValue }) => { const v = String(getValue()); return <span className={cn("text-xs", v === "CRITICAL" && "font-semibold text-danger", v === "HIGH" && "text-accent-text")}>{PRIORITY_LABEL[v as Priority]}</span>; } },
    { accessorKey: "coverage", header: "Coverage", size: 120, cell: ({ getValue }) => <span className="text-xs text-muted">{COVERAGE_LABEL[String(getValue())]}</span> },
    { accessorKey: "nextVisit", header: "Visit", size: 130, cell: ({ row }) => row.original.nextVisit ? <span className="text-xs"><span className="font-mono">{formatDate(row.original.nextVisit)}</span><span className="block truncate text-muted">{row.original.technician}</span></span> : <span className="text-xs text-subtle">—</span> },
    { accessorKey: "sla", header: "SLA", size: 110, cell: ({ row }) => row.original.sla ? <span className={cn("inline-flex items-center gap-1 text-xs font-medium", row.original.sla === "AT_RISK" ? "text-accent-text" : "text-danger")} title={`Response due ${formatDateTime(row.original.responseDueAt)}`}><Timer className="size-3" />{SLA_LABEL[row.original.sla]}</span> : <span className="text-xs text-subtle">—</span> },
    { accessorKey: "status", header: "Status", size: 110, cell: ({ getValue }) => <StatusPill status={CALL_STATUS_LABEL[String(getValue())]!} /> },
  ], []);
  return (
    <>
      <PageHeader title="Service calls" description="Every breakdown, filtration job and AMC visit — with coverage, SLA clock and the chain to quote, job card, site report and invoice."
        actions={canCreate ? <Button variant="primary" onClick={() => setNewOpen(true)}><Plus /> Log call</Button> : undefined} />
      <SplitView
        list={<DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by number, customer, machine…" exportFileName="service-calls"
          toolbar={<FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} dangerKeys={["sla"]} />}
          emptyState={<EmptyState icon={Headset} title="No service calls here" description="Log a call when a customer phones in. Customers can also raise one by scanning the QR sticker on their machine." actions={canCreate ? <Button variant="primary" onClick={() => setNewOpen(true)}><Plus /> Log call</Button> : undefined} />} />}
        detailTitle={preview && <span className="font-mono">{preview.call.docNo}</span>}
        detail={preview && preview.call.id === selectedId ? <CallView key={preview.call.id} data={preview} compact /> : null}
      />
      {canCreate && <NewCallDialog open={newOpen} onOpenChange={closeNew} customers={customers} equipment={equipment} onHire={onHire} prefill={prefill ?? undefined} onSaved={(id) => { saved.current = true; router.replace(`/serve/calls?id=${id}`); }} />}
    </>
  );
}
