"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { ClipboardCheck, FileBadge, Plus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { QcDialog, TestCertDialog, type QcLike, type TcLike } from "./make-dialogs";
import { QC_KIND_LABEL, QC_RESULT_LABEL } from "@/lib/make";
import { formatDate } from "@/lib/format";
import { cancelTestCertAction } from "@/server/actions/make";
import type { QcData } from "@/server/queries/make";
import { cn } from "@/lib/utils";

type Insp = QcData["inspections"][number];
type Cert = QcData["certs"][number];

export function QcView({ data }: { data: QcData }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = React.useState(params.get("tab") === "tc" ? "tc" : "insp");
  const [kind, setKind] = React.useState("pending");
  const [qc, setQc] = React.useState<QcLike | null>(() => { const i = data.inspections.find((x) => x.id === params.get("id")); return i ? toQc(i) : null; });
  const [tc, setTc] = React.useState<{ tc: TcLike; serials: string[] } | null>(() => { const c = data.certs.find((x) => x.id === params.get("id")); return c ? { tc: toTc(c), serials: [c.serialNo] } : null; });
  const [newOpen, setNewOpen] = React.useState<"qc" | "tc" | null>(() => (params.get("new") === "tc" ? "tc" : params.get("new") === "qc" ? "qc" : null));
  const [cancel, setCancel] = React.useState<Cert | null>(null);
  const clearId = () => { if (params.get("id")) { const n = new URLSearchParams(params.toString()); n.delete("id"); router.replace(`${pathname}?${n}`, { scroll: false }); } };
  const insp = data.inspections.filter((i) => kind === "all" ? true : kind === "pending" ? i.status === "PENDING" : i.kind === kind);
  const iCols = React.useMemo<ColumnDef<Insp, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Number", size: 120, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "kind", header: "Kind", size: 100, cell: ({ getValue }) => QC_KIND_LABEL[String(getValue())] },
    { accessorKey: "itemName", header: "Item", cell: ({ getValue }) => <span className="truncate">{String(getValue())}</span> },
    { accessorKey: "refNo", header: "Against", size: 140, cell: ({ row }) => row.original.workOrderId ? <Link className="font-mono text-xs text-info hover:underline" href={`/make/work-orders/${row.original.workOrderId}`} onClick={(e) => e.stopPropagation()}>{row.original.refNo}</Link> : row.original.purchaseDocId ? <Link className="font-mono text-xs text-info hover:underline" href={`/buy/grn/${row.original.purchaseDocId}`} onClick={(e) => e.stopPropagation()}>{row.original.refNo || "GRN"}</Link> : <span className="font-mono text-xs">{row.original.refNo}</span> },
    { id: "qty", header: "Accepted / inspected", size: 150, meta: { align: "right" }, accessorFn: (r) => Number(r.qtyAccepted), cell: ({ row }) => <span className="font-mono text-xs">{row.original.status === "DONE" ? `${Number(row.original.qtyAccepted)} / ${Number(row.original.qtyInspected)}` : Number(row.original.qtyInspected)}</span> },
    { accessorKey: "inspector", header: "Inspector", size: 120, cell: ({ getValue }) => <span className="text-muted">{String(getValue())}</span> },
    { accessorKey: "status", header: "Result", size: 150, cell: ({ row }) => <StatusPill status={row.original.status === "PENDING" ? "Pending" : (QC_RESULT_LABEL[row.original.result] ?? row.original.result)} /> },
  ], []);
  const cCols = React.useMemo<ColumnDef<Cert, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Number", size: 120, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "serialNo", header: "Serial", size: 140, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "modelName", header: "Model", cell: ({ row }) => <span className="truncate">{row.original.modelName}{row.original.customerName && <span className="text-muted"> · {row.original.customerName}</span>}</span> },
    { accessorKey: "testDate", header: "Tested", size: 105, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    { id: "bdv", header: "BDV / moisture", size: 130, accessorFn: (r) => Number(r.bdvAfterKv || 0), cell: ({ row }) => <span className="font-mono text-xs">{row.original.bdvAfterKv || "—"} kV · {row.original.moistureAfterPpm || "—"} ppm</span> },
    { accessorKey: "status", header: "Status", size: 120, cell: ({ row }) => <StatusPill status={row.original.status === "ISSUED" ? (row.original.result === "PASS" ? "Pass" : "Fail") : row.original.status === "CANCELLED" ? "Cancelled" : "Draft"} /> },
  ], []);
  const wosWithSerials = data.workOrders.filter((w) => w.serialNos.length);
  return (
    <>
      <PageHeader title="Quality & test certificates" description="Incoming inspection of purchased material, in-process and final inspection of machines, and the factory acceptance test certificate for every serial number."
        actions={data.perms.edit ? <div className="flex gap-2"><Button variant="outline" onClick={() => setNewOpen("qc")}><ClipboardCheck /> New inspection</Button><Button variant="primary" onClick={() => setNewOpen("tc")}><FileBadge /> New test certificate</Button></div> : undefined} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="insp">Inspections ({data.inspections.filter((i) => i.status === "PENDING").length} pending)</TabsTrigger><TabsTrigger value="tc">Test certificates ({data.certs.length})</TabsTrigger></TabsList>
        <TabsContent value="insp" className="pt-3">
          <DataTable data={insp} columns={iCols} getRowId={(r) => r.id} onSelect={(r) => setQc(toQc(r))} searchPlaceholder="Filter by item, reference…" exportFileName="qc-inspections"
            toolbar={<div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Filter">{[["pending", "Pending"], ["INCOMING", "Incoming"], ["IN_PROCESS", "In-process"], ["FINAL", "Final"], ["all", "All"]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k!)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", kind === k ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{l}</button>)}</div>}
            emptyState={<EmptyState icon={ClipboardCheck} title="Nothing to inspect" description="Incoming inspections are created when a GRN is posted; final inspections follow the testing stage of a work order." />} />
        </TabsContent>
        <TabsContent value="tc" className="pt-3">
          <DataTable data={data.certs} columns={cCols} getRowId={(r) => r.id} onSelect={(r) => setTc({ tc: toTc(r), serials: [r.serialNo] })} searchPlaceholder="Filter by serial, model, customer…" exportFileName="test-certificates"
            emptyState={<EmptyState icon={FileBadge} title="No test certificates yet" description="Record the factory acceptance test for each serial number before completing a work order." />} />
        </TabsContent>
      </Tabs>
      <QcDialog key={qc ? qc.id ?? "new" : "none"} qc={qc} onClose={() => { setQc(null); clearId(); }} readOnly={!data.perms.edit} />
      {tc && <TestCertDialog key={tc.tc.id ?? tc.tc.serialNo} tc={tc.tc} serials={tc.serials} onClose={() => { setTc(null); clearId(); }} onCancelCert={data.perms.cancel ? () => { const c = data.certs.find((x) => x.id === tc.tc.id) ?? null; setTc(null); setCancel(c); } : undefined} />}
      <NewDialog kind={newOpen} onClose={() => setNewOpen(null)} data={data} onPickQc={(q) => setQc(q)} onPickTc={(t, s) => setTc({ tc: t, serials: s })} wos={wosWithSerials} />
      <CancelTc cert={cancel} onClose={() => setCancel(null)} />
    </>
  );
}

const toQc = (i: Insp): QcLike => ({ id: i.id, kind: i.kind as QcLike["kind"], status: i.status, itemName: i.itemName, refNo: i.refNo, workOrderId: i.workOrderId, qtyInspected: i.qtyInspected, qtyAccepted: i.qtyAccepted, qtyRejected: i.qtyRejected, checks: i.checks, remarks: i.remarks });
const toTc = (c: Cert): TcLike => ({ id: c.id, workOrderId: c.workOrderId, serialNo: c.serialNo, testDate: c.testDate, status: c.status, capacityLph: c.capacityLph, flowRateLph: c.flowRateLph, vacuumMbar: c.vacuumMbar, heaterKw: c.heaterKw, oilTempC: c.oilTempC, bdvBeforeKv: c.bdvBeforeKv, bdvAfterKv: c.bdvAfterKv, moistureBeforePpm: c.moistureBeforePpm, moistureAfterPpm: c.moistureAfterPpm, tests: c.tests, remarks: c.remarks, witnessedBy: c.witnessedBy, modelName: c.modelName });

function NewDialog({ kind, onClose, data, onPickQc, onPickTc, wos }: { kind: "qc" | "tc" | null; onClose: () => void; data: QcData; onPickQc: (q: QcLike) => void; onPickTc: (t: TcLike, serials: string[]) => void; wos: QcData["workOrders"] }) {
  const [woId, setWoId] = React.useState("");
  const [qk, setQk] = React.useState<"IN_PROCESS" | "FINAL">("FINAL");
  const list = kind === "tc" ? wos : data.workOrders;
  const wo = list.find((w) => w.id === woId);
  const used = new Set(data.certs.filter((c) => c.status !== "CANCELLED").map((c) => c.serialNo));
  const free = wo?.serialNos.filter((s) => !used.has(s)) ?? [];
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={kind === "tc" ? "New test certificate" : "New inspection"} description={kind === "tc" ? "Pick the work order; one certificate per serial number." : "In-process or final inspection of a work order. Incoming inspections come from GRNs."}>
        <div className="space-y-3">
          <Field label="Work order" htmlFor="nq-wo" required><NativeSelect id="nq-wo" value={woId} onChange={(e) => setWoId(e.target.value)}><option value="">—</option>{list.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</NativeSelect></Field>
          {kind === "qc" && <Field label="Kind" htmlFor="nq-k"><NativeSelect id="nq-k" value={qk} onChange={(e) => setQk(e.target.value as "FINAL")}><option value="FINAL">Final</option><option value="IN_PROCESS">In-process</option></NativeSelect></Field>}
          {kind === "tc" && wo && free.length === 0 && <p className="text-sm text-muted">Every serial of this work order already has a certificate.</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!wo || (kind === "tc" && !free.length)} onClick={() => {
              if (kind === "qc") onPickQc({ kind: qk, itemName: wo!.label.split(" · ").slice(1).join(" · "), refNo: wo!.label.split(" · ")[0], workOrderId: wo!.id, qtyInspected: String(Number(wo!.qty)) });
              else onPickTc({ workOrderId: wo!.id, serialNo: free[0]!, testDate: new Date().toISOString().slice(0, 10), modelName: wo!.label.split(" · ").slice(1).join(" · "), tests: [] }, free);
              onClose();
            }}><Plus /> Continue</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CancelTc({ cert, onClose }: { cert: Cert | null; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = React.useState("");
  return (
    <Dialog open={!!cert} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Cancel ${cert?.docNo ?? ""}`} description="The serial number can then be re-tested on a new certificate.">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await cancelTestCertAction(cert!.id, reason); if (!r.ok) return void toast.error(r.error); toast.success("Certificate cancelled"); setReason(""); onClose(); router.refresh(); }}>
          <Field label="Reason" htmlFor="ct-r" required><Textarea id="ct-r" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={reason.trim().length < 3}>Cancel certificate</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
