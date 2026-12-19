"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Ban, CheckCheck, ChevronDown, ClipboardCheck, FileBadge, Loader2, PackageMinus, PackagePlus, Play, Plus, RefreshCw, ShoppingCart, Trash2, Truck, Wrench } from "lucide-react";
import Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { DocChainStrip, type ChainNode } from "@/components/ui/doc-chain";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { JobCardDialog, QcDialog, TestCertDialog, type JobCardLike, type QcLike, type TcLike } from "./make-dialogs";
import { JOB_STATUS_LABEL, QC_KIND_LABEL, QC_RESULT_LABEL, WO_STATUS_LABEL } from "@/lib/make";
import { STOCK_DOC_LABEL } from "@/lib/stock";
import { formatDate, formatDateTime, formatINR, formatIndianNumber } from "@/lib/format";
import { completeWorkOrderAction, indentFromMrpAction, issueMaterialsAction, reloadBomAction, saveOrderBomLineAction, woTransitionAction } from "@/server/actions/make";
import type { WorkOrderData } from "@/server/queries/make";
import { cn } from "@/lib/utils";

const QTY = (v: string) => formatIndianNumber(v || "0", Number(v) % 1 ? 3 : 0);
const TC_STATUS: Record<string, string> = { DRAFT: "Draft", ISSUED: "Issued", CANCELLED: "Cancelled" };

export function WorkOrderView({ data, items }: { data: WorkOrderData; items: { id: string; label: string }[] }) {
  const router = useRouter();
  const { wo, bom, jobCards, perms } = data;
  const [busy, setBusy] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState(wo.status === "DRAFT" || wo.status === "RELEASED" ? "materials" : "stages");
  const [card, setCard] = React.useState<JobCardLike | null>(null);
  const [qc, setQc] = React.useState<QcLike | null>(null);
  const [tc, setTc] = React.useState<TcLike | null>(null);
  const [issue, setIssue] = React.useState<"ISSUE" | "RETURN" | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [addLine, setAddLine] = React.useState(false);
  const open = ["RELEASED", "IN_PROGRESS"].includes(wo.status);
  const act = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(msg);
    router.refresh();
  };
  const shorts = bom.filter((l) => l.short && ["RAW", "BOUGHT_OUT", "CONSUMABLE", "SPARE"].includes(l.type));
  const pendingCards = jobCards.filter((c) => !["DONE", "SKIPPED"].includes(c.status));
  const finalQc = data.qc.find((q) => q.kind === "FINAL");
  const testingDone = jobCards.find((c) => c.stage === "TESTING")?.status === "DONE";
  const missingTc = wo.serialNos.filter((s) => !data.certs.some((c) => c.serialNo === s && c.status !== "CANCELLED"));
  const allTcIssued = wo.serialNos.length > 0 && wo.serialNos.every((s) => data.certs.some((c) => c.serialNo === s && c.status === "ISSUED" && c.result === "PASS"));
  const newTc = (serial: string): TcLike => ({ workOrderId: wo.id, serialNo: serial, testDate: new Date().toISOString().slice(0, 10), capacityLph: wo.capacityLph, modelName: wo.description, tests: [] });
  const finalQcDraft: QcLike = { kind: "FINAL", itemName: wo.description, refNo: wo.docNo, workOrderId: wo.id, qtyInspected: String(Number(wo.qty)) };

  const next: NextAction[] = [];
  if (wo.status === "DRAFT" && perms.edit) {
    next.push({ label: "Release to production", icon: Play, primary: true, onClick: () => void act("release", () => woTransitionAction(wo.id, "RELEASED"), "Released — serial numbers assigned, stores notified") });
    next.push({ label: "Reload BOM from template", icon: RefreshCw, onClick: () => void act("reload", () => reloadBomAction(wo.id), "BOM reloaded") });
  }
  if (open && perms.issue && bom.some((l) => Number(l.open) > 0 && ["RAW", "BOUGHT_OUT", "CONSUMABLE", "SPARE"].includes(l.type))) next.push({ label: "Issue materials", icon: PackageMinus, primary: wo.status === "RELEASED", onClick: () => setIssue("ISSUE") });
  if (open && shorts.length && perms.indent) next.push({ label: `Indent ${shorts.length} short item${shorts.length > 1 ? "s" : ""}`, icon: ShoppingCart, onClick: () => void act("indent", () => indentFromMrpAction(shorts.map((l) => ({ itemId: l.itemId, qty: new Decimal(l.open).sub(l.onHand).toString(), workOrderId: wo.id }))), "Indent raised for the shortages") });
  if (open && pendingCards.length && perms.jobCard) { const c = pendingCards[0]!; next.push({ label: `${c.status === "PENDING" ? "Start" : "Update"} ${c.stageLabel.split(" (")[0]!.toLowerCase()}`, icon: Wrench, primary: wo.status === "IN_PROGRESS" && !testingDone, onClick: () => setCard(c) }); }
  if (open && testingDone && perms.qc) {
    if (!finalQc) next.push({ label: "Final inspection", icon: ClipboardCheck, primary: true, onClick: () => setQc(finalQcDraft) });
    if (missingTc.length) next.push({ label: `Test certificate ${missingTc[0]}`, icon: FileBadge, primary: !!finalQc, onClick: () => setTc(newTc(missingTc[0]!)) });
  }
  if (open && !pendingCards.length && allTcIssued && finalQc?.status === "DONE" && perms.edit) next.push({ label: "Complete into finished goods", icon: CheckCheck, primary: true, onClick: () => void act("complete", () => completeWorkOrderAction(wo.id), "Completed — machines moved to finished goods") });
  if (wo.status === "COMPLETED" && wo.soId && perms.dispatch) next.push({ label: "Dispatch: create invoice from the sales order", icon: Truck, primary: true, onClick: () => router.push(`/sell/sales-orders/${wo.soId}`) });
  if (wo.status === "COMPLETED" && perms.edit) next.push({ label: "Close work order", icon: CheckCheck, onClick: () => void act("close", () => woTransitionAction(wo.id, "CLOSED"), "Closed") });
  const hint = wo.status === "IN_PROGRESS" && pendingCards.length ? `${jobCards.length - pendingCards.length} of ${jobCards.length} stages done` : wo.status === "COMPLETED" ? "Finished — waiting for dispatch" : undefined;

  const nodes: ChainNode[] = data.chain.map((c) => ({ type: c.type, docNo: c.docNo, href: c.href, current: c.current, status: c.statusText }));

  return (
    <div className="@container space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="ghost" size="icon-sm" aria-label="Back to list" asChild><Link href="/make/work-orders"><ArrowLeft /></Link></Button>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-lg font-semibold">{wo.docNo}</h1>
            <StatusPill status={WO_STATUS_LABEL[wo.status] ?? wo.status} />
            {wo.priority === "HIGH" && <Badge tone="attention">High priority</Badge>}
          </div>
          <p className="text-sm text-muted">{wo.description} × {Number(wo.qty)}{wo.soNo && <> · <Link className="hover:underline" href={`/sell/sales-orders/${wo.soId}`}>{wo.soNo}</Link> · {wo.customerName}</>}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <div className="w-40"><span className="block text-xs text-muted">Progress {wo.progressPct}%</span><span className="mt-1 block h-2 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-foreground/70" style={{ width: `${wo.progressPct}%` }} /></span></div>
          {(perms.cancel || perms.edit) && ["DRAFT", "RELEASED", "IN_PROGRESS"].includes(wo.status) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline">More <ChevronDown /></Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                {open && perms.issue && <DropdownMenuItem onSelect={() => setIssue("RETURN")}><PackagePlus /> Return unused material</DropdownMenuItem>}
                {open && perms.qc && <DropdownMenuItem onSelect={() => setQc({ kind: "IN_PROCESS", itemName: wo.description, refNo: wo.docNo, workOrderId: wo.id, qtyInspected: String(Number(wo.qty)) })}><ClipboardCheck /> In-process inspection</DropdownMenuItem>}
                {perms.cancel && wo.status !== "IN_PROGRESS" && <><DropdownMenuSeparator /><DropdownMenuItem className="text-danger" onSelect={() => setCancelOpen(true)}><Ban /> Cancel work order</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {nodes.length > 1 && <DocChainStrip nodes={nodes} />}
      <NextBestActionBar actions={next} hint={hint} />
      {busy && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Working…</p>}
      {wo.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {wo.cancelledReason}</p>}
      {bom.length === 0 && <p className="flex items-center gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm"><AlertTriangle className="size-4" /> No BOM — add components below or create the machine&apos;s BOM template, then reload.</p>}

      <div className="rounded-lg border border-border bg-surface p-3">
        <DL cols={3} items={[
          ["Due", wo.dueDate ? formatDate(wo.dueDate) : "—"], ["Stores", wo.storeName || "—"], ["Finished goods to", wo.fgName || "—"],
          ["Serial numbers", wo.serialNos.length ? <span className="font-mono text-xs">{wo.serialNos.join(", ")}</span> : "Assigned at release"],
          ...(wo.releasedAt ? [["Released", formatDateTime(wo.releasedAt)] as [string, React.ReactNode]] : []),
          ...(wo.completedAt ? [["Completed", formatDateTime(wo.completedAt)] as [string, React.ReactNode]] : []),
        ]} />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="materials">Materials{shorts.length > 0 && open && <Badge tone="danger" className="ml-1.5">{shorts.length} short</Badge>}</TabsTrigger>
          <TabsTrigger value="stages">Stages ({jobCards.length - pendingCards.length}/{jobCards.length})</TabsTrigger>
          <TabsTrigger value="quality">Quality & tests</TabsTrigger>
          {data.cost && <TabsTrigger value="cost">Job costing</TabsTrigger>}
          <TabsTrigger value="moves">Movements ({data.stockDocs.length})</TabsTrigger>
          <TabsTrigger value="files">Files ({data.extras.attachments.length})</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="materials" className="space-y-2 pt-4">
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-border text-left text-xs text-muted"><tr><th className="px-3 py-2">Component</th><th className="px-3 py-2">Sub-assembly / stage</th><th className="px-3 py-2 text-right">Per unit</th><th className="px-3 py-2 text-right">Required</th><th className="px-3 py-2 text-right">Issued</th><th className="px-3 py-2 text-right">In stores</th>{data.cost && <th className="px-3 py-2 text-right">Std rate</th>}{wo.status === "DRAFT" && perms.edit && <th className="w-10" />}</tr></thead>
              <tbody>
                {bom.map((l) => (
                  <tr key={l.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">{l.description}<span className="block font-mono text-xs text-muted">{l.code}</span></td>
                    <td className="px-3 py-2 text-xs text-muted">{[l.path, l.stage && l.stage.charAt(0) + l.stage.slice(1).toLowerCase()].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs">{QTY(l.qtyPer)}</td>
                    <td className="px-3 py-2 text-right font-mono">{QTY(l.requiredQty)} <span className="text-xs text-muted">{l.uomCode}</span></td>
                    <td className={cn("px-3 py-2 text-right font-mono", Number(l.open) === 0 && "text-success")}>{QTY(l.issuedQty)}</td>
                    <td className={cn("px-3 py-2 text-right font-mono", l.short && Number(l.open) > 0 && "text-danger")}>{QTY(l.onHand)}{l.short && Number(l.open) > 0 && <span className="block text-[11px]">short {QTY(new Decimal(l.open).sub(l.onHand).toString())}</span>}</td>
                    {data.cost && <td className="px-3 py-2 text-right"><Amount value={l.stdRate ?? "0"} /></td>}
                    {wo.status === "DRAFT" && perms.edit && <td><Button variant="ghost" size="icon-sm" aria-label={`Remove ${l.description}`} onClick={() => void act("rm", () => saveOrderBomLineAction(wo.id, { id: l.id, itemId: l.itemId, requiredQty: l.requiredQty, remove: true }), "Removed")}><Trash2 /></Button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {wo.status === "DRAFT" && perms.edit && <Button size="sm" variant="ghost" onClick={() => setAddLine(true)}><Plus /> Add component</Button>}
          {wo.status !== "DRAFT" && <p className="text-xs text-muted">The order BOM was frozen at release. Changes to the template (ECNs) do not affect this order.</p>}
        </TabsContent>

        <TabsContent value="stages" className="pt-4">
          <ol className="space-y-2">
            {jobCards.map((c) => (
              <li key={c.id} className={cn("flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm", c.status === "DONE" && "opacity-80")}>
                <span className={cn("flex size-7 items-center justify-center rounded-full border font-mono text-xs", c.status === "DONE" ? "border-success bg-success-soft text-success" : c.status === "IN_PROGRESS" ? "border-accent bg-accent-soft" : "border-border")}>{c.seq}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.stageLabel} {c.outsourced && <Badge tone="info" className="ml-1">Job work</Badge>}</p>
                  <p className="text-xs text-muted">
                    <span className="font-mono">{c.docNo}</span> · planned {Number(c.plannedHours)} h{Number(c.actualHours) > 0 && ` · actual ${Number(c.actualHours)} h`}
                    {c.operatorName && ` · ${c.operatorName}`}{c.outsourced && c.vendorName && ` · ${c.vendorName}`}{c.sentOn && ` · sent ${formatDate(c.sentOn)}`}{c.receivedOn && ` · back ${formatDate(c.receivedOn)}`}
                  </p>
                  {c.remarks && <p className="text-xs">{c.remarks}</p>}
                </div>
                <StatusPill status={JOB_STATUS_LABEL[c.status] ?? c.status} />
                {open && perms.jobCard && <Button size="sm" variant={c.status === "DONE" ? "ghost" : "outline"} onClick={() => setCard(c)}>{c.status === "DONE" ? "View" : c.status === "PENDING" ? "Start / update" : "Update"}</Button>}
              </li>
            ))}
          </ol>
        </TabsContent>

        <TabsContent value="quality" className="grid grid-cols-1 gap-4 pt-4 @3xl:grid-cols-2">
          <div>
            <SectionTitle action={open && perms.qc ? <Button size="sm" variant="ghost" onClick={() => setQc(finalQc ? { ...finalQcDraft, kind: "IN_PROCESS" } : finalQcDraft)}><Plus /> Inspection</Button> : undefined}>Inspections</SectionTitle>
            {data.qc.length === 0 ? <p className="text-sm text-muted">No inspections yet. Final inspection follows the testing stage.</p> : (
              <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                {data.qc.map((q) => <li key={q.id}><Link href={`/make/qc?id=${q.id}`} className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2"><span className="font-mono text-xs">{q.docNo}</span><span>{QC_KIND_LABEL[q.kind]}</span><span className="text-xs text-muted">{q.inspector}</span><StatusPill className="ml-auto" status={q.status === "PENDING" ? "Pending" : (QC_RESULT_LABEL[q.result] ?? q.result)} /></Link></li>)}
              </ul>
            )}
          </div>
          <div>
            <SectionTitle>Test certificates</SectionTitle>
            {wo.serialNos.length === 0 ? <p className="text-sm text-muted">Serial numbers are assigned at release.</p> : (
              <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                {wo.serialNos.map((s) => {
                  const c = data.certs.find((x) => x.serialNo === s && x.status !== "CANCELLED");
                  return (
                    <li key={s} className="flex items-center gap-2 px-3 py-2">
                      <span className="font-mono text-xs">{s}</span>
                      {c ? <>
                        <span className="font-mono text-xs text-muted">{c.docNo} · BDV {c.bdvAfterKv || "—"} kV · {c.moistureAfterPpm || "—"} ppm</span>
                        <StatusPill className="ml-auto" status={c.status === "ISSUED" ? (c.result === "PASS" ? "Pass" : "Fail") : TC_STATUS[c.status]!} />
                        {c.status === "ISSUED" ? <Button size="sm" variant="ghost" asChild><a href={`/api/make/test-certs/${c.id}/pdf`} target="_blank" rel="noreferrer">PDF</a></Button> : <Button size="sm" variant="ghost" asChild><Link href={`/make/qc?tab=tc&id=${c.id}`}>Open</Link></Button>}
                      </> : <>
                        <span className="ml-auto text-xs text-muted">Not tested</span>
                        {open && perms.qc && testingDone && <Button size="sm" variant="outline" onClick={() => setTc(newTc(s))}>Record test</Button>}
                      </>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </TabsContent>

        {data.cost && (
          <TabsContent value="cost" className="pt-4">
            <div className="max-w-2xl overflow-hidden rounded-lg border border-border bg-surface">
              <table className="w-full text-sm">
                <thead className="border-b border-border text-left text-xs text-muted"><tr><th className="px-3 py-2" /><th className="px-3 py-2 text-right">Estimated</th><th className="px-3 py-2 text-right">Actual</th></tr></thead>
                <tbody>
                  {(["material", "labour", "jobWork", "overhead"] as const).map((k) => <tr key={k} className="border-b border-border"><td className="px-3 py-2 capitalize">{k === "jobWork" ? "Job work" : k}</td><td className="px-3 py-2 text-right"><Amount value={data.cost!.estimated[k]} /></td><td className="px-3 py-2 text-right"><Amount value={data.cost!.actual[k]} /></td></tr>)}
                  <tr className="font-semibold"><td className="px-3 py-2">Total</td><td className="px-3 py-2 text-right"><Amount value={data.cost.estimated.total} /></td><td className="px-3 py-2 text-right"><Amount value={data.cost.actual.total} /></td></tr>
                </tbody>
              </table>
              <p className="border-t border-border px-3 py-2 text-xs text-muted">
                Variance <span className={cn("font-mono", Number(data.cost.variance) > 0 ? "text-danger" : "text-success")}>{formatINR(data.cost.variance)}{data.cost.variancePct && ` (${data.cost.variancePct}%)`}</span>
                {data.cost.estMarginPct && <> · margin est. <span className="font-mono">{data.cost.estMarginPct}%</span> / actual <span className="font-mono">{data.cost.actMarginPct}%</span></>}
                {" "}· labour ₹{wo.labourRate}/h · overhead {wo.overheadPct}% · visible to your role only
              </p>
            </div>
          </TabsContent>
        )}

        <TabsContent value="moves" className="pt-4">
          {data.stockDocs.length === 0 ? <p className="text-sm text-muted">No material has moved yet.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {data.stockDocs.map((d) => <li key={d.id}><Link href={`/buy/stock?tab=${d.docType === "GATEPASS" ? "gatepass" : "docs"}&doc=${d.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-surface-2"><span className="font-mono text-xs">{d.docNo}</span><span>{STOCK_DOC_LABEL[d.docType]}{d.partyName && ` · ${d.partyName}`}</span><span className="font-mono text-xs text-muted">{formatDate(d.docDate)} · {d.lines} item(s)</span><StatusPill className="ml-auto" status={({ DRAFT: "Draft", POSTED: "Posted", CANCELLED: "Cancelled", RETURNED: "Returned" } as Record<string, string>)[d.status] ?? d.status} /></Link></li>)}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="files" className="pt-4"><Attachments entity="WorkOrder" entityId={wo.id} items={data.extras.attachments} canEdit={perms.edit} /></TabsContent>
        <TabsContent value="history" className="pt-4"><HistoryList logs={data.extras.logs} /></TabsContent>
      </Tabs>

      <JobCardDialog key={card?.id ?? "card-none"} card={card} vendors={data.vendors} onClose={() => setCard(null)} />
      <QcDialog key={qc ? `${qc.kind}-${qc.id ?? "new"}` : "qc-none"} qc={qc} onClose={() => setQc(null)} />
      <TestCertDialog key={tc ? tc.serialNo : "tc-none"} tc={tc} serials={wo.serialNos} onClose={() => setTc(null)} />
      <IssueDialog key={issue ?? "issue-none"} kind={issue} onClose={() => setIssue(null)} data={data} />
      <AddLineDialog open={addLine} onClose={() => setAddLine(false)} woId={wo.id} items={items} />
      <CancelWo open={cancelOpen} onClose={() => setCancelOpen(false)} onConfirm={(r) => act("cancel", () => woTransitionAction(wo.id, "CANCELLED", r), "Work order cancelled")} />
    </div>
  );
}

function IssueDialog({ kind, onClose, data }: { kind: "ISSUE" | "RETURN" | null; onClose: () => void; data: WorkOrderData }) {
  const router = useRouter();
  const lines = data.bom.filter((l) => ["RAW", "BOUGHT_OUT", "CONSUMABLE", "SPARE"].includes(l.type) && (kind === "ISSUE" ? Number(l.open) > 0 : Number(l.issuedQty) > 0));
  const [qty, setQty] = React.useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, kind === "ISSUE" ? new Decimal(Decimal.min(l.open, Decimal.max(0, l.onHand))).toString() : "0"])));
  const [busy, setBusy] = React.useState(false);
  if (!kind) return null;
  const go = async () => {
    setBusy(true);
    const r = await issueMaterialsAction(data.wo.id, kind, lines.map((l) => ({ lineId: l.id, qty: qty[l.id] || "0" })).filter((x) => Number(x.qty) > 0));
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`${kind === "ISSUE" ? "Material issue" : "Material return"} ${r.data!.docNo} posted`);
    onClose();
    router.refresh();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={kind === "ISSUE" ? "Issue materials" : "Return unused material"} description={kind === "ISSUE" ? `From ${data.wo.storeName}. Quantities default to what is open and in stock.` : `Back to ${data.wo.storeName} at the rate it was issued.`} className="max-w-2xl">
        {lines.length === 0 ? <p className="text-sm text-muted">{kind === "ISSUE" ? "Everything is issued." : "Nothing is issued yet."}</p> : (
          <div className="space-y-3">
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface text-left text-xs text-muted"><tr><th className="py-1">Component</th><th className="py-1 text-right">{kind === "ISSUE" ? "Open" : "Issued"}</th>{kind === "ISSUE" && <th className="py-1 text-right">In stores</th>}<th className="w-28 py-1 text-right">Qty</th></tr></thead>
                <tbody>{lines.map((l) => <tr key={l.id} className="border-t border-border"><td className="py-1.5">{l.description}</td><td className="py-1.5 text-right font-mono text-xs">{QTY(kind === "ISSUE" ? l.open : l.issuedQty)} {l.uomCode}</td>{kind === "ISSUE" && <td className={cn("py-1.5 text-right font-mono text-xs", l.short && "text-danger")}>{QTY(l.onHand)}</td>}<td className="py-1.5"><Input aria-label={`Quantity ${l.description}`} className="h-8 text-right font-mono" value={qty[l.id] ?? ""} onChange={(e) => setQty((s) => ({ ...s, [l.id]: e.target.value }))} /></td></tr>)}</tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void go()}>{busy && <Loader2 className="animate-spin" />} Post {kind === "ISSUE" ? "issue" : "return"}</Button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddLineDialog({ open, onClose, woId, items }: { open: boolean; onClose: () => void; woId: string; items: { id: string; label: string }[] }) {
  const router = useRouter();
  const [itemId, setItemId] = React.useState("");
  const [qty, setQty] = React.useState("1");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Add component" description="Added to this order's BOM only — the template is unchanged.">
        <div className="space-y-3">
          <Field label="Item" required><Combobox aria-label="Item" value={itemId} onChange={setItemId} options={items.map((i) => ({ value: i.id, label: i.label }))} /></Field>
          <Field label="Total quantity required" htmlFor="al-q"><Input id="al-q" className="text-right font-mono" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!itemId} onClick={async () => { const r = await saveOrderBomLineAction(woId, { itemId, requiredQty: qty }); if (!r.ok) return void toast.error(r.error); toast.success("Component added"); onClose(); router.refresh(); }}>Add</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CancelWo({ open, onClose, onConfirm }: { open: boolean; onClose: () => void; onConfirm: (r: string) => Promise<void> }) {
  const [text, setText] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Cancel work order" description="Materials already issued must be returned first.">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await onConfirm(text); setText(""); onClose(); }}>
          <Field label="Reason" htmlFor="cw-r" required><Textarea id="cw-r" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={text.trim().length < 3}>Cancel work order</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

