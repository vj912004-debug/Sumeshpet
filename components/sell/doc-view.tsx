"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Ban, Check, CheckCheck, ChevronDown, FileDown, GitBranch, Loader2, Mail, MessageSquare, Pencil, Printer, Send, ThumbsDown, X, XCircle, Plus, Trash2, Clock } from "lucide-react";
import Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox, Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { DocChainStrip, type ChainNode } from "@/components/ui/doc-chain";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { statusLabel, type SalesDocType } from "@/lib/doc-status";
import { DOC_LABEL, DOC_ROUTE, KIND_LABEL } from "@/lib/config";
import { LOST_REASONS } from "@/lib/lead-score";
import { amountInWords } from "@/lib/amount-words";
import { formatDate, formatDateTime, formatINR, formatIndianNumber } from "@/lib/format";
import { convertDocAction, decideApprovalAction, docActionAction, reviseDocAction, saveMilestonesAction, submitDocAction } from "@/server/actions/sales";
import { contractFromQuoteAction } from "@/server/actions/rent";
import { amcFromQuoteAction } from "@/server/actions/serve";
import { workOrdersFromSoAction } from "@/server/actions/make";
import { generateIrnAction } from "@/server/actions/money";
import { InvoiceCollectionTab, InvoiceDialogs, InvoiceDispatchTab, useInvoiceActions, type InvoiceDialog } from "@/components/money/invoice-panel";
import type { loadDocView } from "@/server/queries/sales-docs";
import { cn } from "@/lib/utils";

type ViewData = NonNullable<Awaited<ReturnType<typeof loadDocView>>>;
const ROLE_NAME: Record<string, string> = { owner: "the owner", sales: "Sales", accounts: "Accounts", service_manager: "the service manager", rental_manager: "the rental manager", purchase: "Purchase" };

export function DocView({ data }: { data: ViewData }) {
  const router = useRouter();
  const { doc, lines, perms } = data;
  const type = doc.docType as SalesDocType;
  const [busy, setBusy] = React.useState<string | null>(null);
  const [convertTo, setConvertTo] = React.useState<SalesDocType | null>(null);
  const [reason, setReason] = React.useState<"cancel" | "markLost" | null>(null);
  const [decide, setDecide] = React.useState<{ id: string; approve: boolean } | null>(null);
  const [sendOpen, setSendOpen] = React.useState(false);
  const [invDialog, setInvDialog] = React.useState<InvoiceDialog>(null);
  const inv = useInvoiceActions();
  const money = data.money;
  const posted = ["APPROVED", "SENT"].includes(doc.status);
  const pending = data.approvals.filter((a) => a.status === "PENDING");
  const myPending = pending.filter((a) => perms.approve && (perms.roleKey === "owner" || perms.roleKey === a.approverRoleKey));
  const can = (a: string) => data.actions.includes(a as never);
  const pdfHref = `/api/docs/${doc.id}/pdf`;

  const act = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(msg);
    router.refresh();
  };
  const submit = () => act("submit", async () => {
    const r = await submitDocAction(doc.id);
    if (r.ok && r.data?.status === "PENDING_APPROVAL") toast.info("Approval needed — the approver has been notified.");
    return r;
  }, "Submitted");
  const revise = async () => {
    setBusy("revise");
    const r = await reviseDocAction(doc.id);
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success("New revision created as draft");
    router.push(`${DOC_ROUTE[type]}/${r.data!.id}/edit`);
  };

  const createSpecial = async (op: "rental" | "amc") => {
    setBusy(op);
    const r = op === "rental" ? await contractFromQuoteAction(doc.id) : await amcFromQuoteAction(doc.id);
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(op === "rental" ? "Rental contract created as draft" : "AMC contract created as draft");
    router.push(op === "rental" ? `/rent/contracts/${r.data!.id}` : `/serve/amc?id=${r.data!.id}`);
  };

  // Chain: existing docs + ghost chips for possible conversions
  const nodes: ChainNode[] = data.chain.map((c) => ({ type: c.type, docNo: c.docNo, href: c.href, current: c.current, status: c.status }));
  for (const c of data.conversions) if (!data.chain.some((x) => x.type === c.to && x.status !== "CANCELLED")) nodes.push({ type: c.to, convertLabel: c.label });

  const next: NextAction[] = [];
  if (doc.status === "DRAFT" && perms.edit) {
    next.push({ label: "Submit", icon: Send, primary: true, onClick: () => void submit() });
    next.push({ label: "Edit", icon: Pencil, onClick: () => router.push(`${DOC_ROUTE[type]}/${doc.id}/edit`) });
  }
  if (myPending.length) {
    next.push({ label: "Approve", icon: Check, primary: true, onClick: () => setDecide({ id: myPending[0]!.id, approve: true }) });
    next.push({ label: "Reject", icon: ThumbsDown, onClick: () => setDecide({ id: myPending[0]!.id, approve: false }) });
  }
  if (["APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(doc.status)) {
    data.special.forEach((sp) => next.push({ label: sp.label, icon: GitBranch, primary: doc.status !== "APPROVED", onClick: () => void createSpecial(sp.op) }));
    data.conversions.forEach((c, i) => next.push({ label: c.label, icon: GitBranch, primary: i === 0 && doc.status !== "APPROVED", onClick: () => setConvertTo(c.to) }));
    if (can("markSent") && perms.edit && doc.status === "APPROVED") next.unshift({ label: "Send to customer", icon: Send, primary: true, onClick: () => setSendOpen(true) });
  }
  if (perms.workOrder) next.unshift({ label: "Create work orders", icon: GitBranch, primary: true, onClick: () => void (async () => {
    setBusy("wo");
    const r = await workOrdersFromSoAction(doc.id);
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`Created ${r.data!.docNos.join(", ")}`);
    router.push(r.data!.ids.length === 1 ? `/make/work-orders/${r.data!.ids[0]}` : "/make/work-orders");
  })() });
  if (type === "TI" && money && posted) {
    const m = money;
    if (m.perms.dispatch && (m.einvoice.status === "PENDING" || m.einvoice.status === "FAILED")) next.unshift({ label: m.einvoice.status === "FAILED" ? "Retry IRN" : "Generate IRN", icon: Send, primary: true, onClick: () => void inv.act("irn", () => generateIrnAction(doc.id), "IRN generated") });
    else if (m.perms.dispatch && doc.kind === "MACHINE" && m.ewb.status !== "GENERATED" && !m.commissioning) next.push({ label: m.transport.distanceKm ? "Transport & e-way bill" : "Enter transport details", icon: Send, onClick: () => setInvDialog("transport") });
    if (m.perms.dispatch && doc.kind === "MACHINE" && !m.commissioning && m.ewb.status === "GENERATED") next.push({ label: "Record commissioning", icon: CheckCheck, primary: true, onClick: () => setInvDialog("commission") });
    if (m.perms.receipt && Number(m.balance) > 0) next.push({ label: "Record receipt", icon: Plus, onClick: () => router.push(`/money/receipts?new=1&customer=${doc.customerId}&invoice=${doc.id}`) });
    if (m.perms.creditNote) next.push({ label: "Credit note", icon: XCircle, onClick: () => setInvDialog("creditNote") });
  }
  const hint = doc.status === "PENDING_APPROVAL" && !myPending.length ? `Waiting for ${pending.map((p) => ROLE_NAME[p.approverRoleKey] ?? p.approverRoleKey).join(", ")} to approve` : undefined;

  return (
    <div className="@container space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="ghost" size="icon-sm" aria-label="Back to list" asChild><Link href={DOC_ROUTE[type]!}><ArrowLeft /></Link></Button>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-lg font-semibold">{doc.docNo}</h1>
            <StatusPill status={statusLabel(type, doc.status)} />
            <Badge>{KIND_LABEL[doc.kind]}</Badge>
            {doc.isAiDrafted && <Badge tone="info">AI draft</Badge>}
          </div>
          <p className="text-sm text-muted">
            {DOC_LABEL[type]} · <Link className="hover:underline" href={`/sell/customers?id=${doc.customerId}`}>{doc.customerName}</Link> · {formatDate(doc.docDate)}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="mr-2 text-right"><span className="block text-xs text-muted">Grand total</span><span className="font-mono text-lg font-semibold">{formatINR(doc.grandTotal)}</span></span>
          {doc.status === "DRAFT" && perms.edit && <Button variant="outline" asChild><Link href={`${DOC_ROUTE[type]}/${doc.id}/edit`}><Pencil /> Edit</Link></Button>}
          <Button variant="outline" asChild><a href={pdfHref} target="_blank" rel="noreferrer"><Printer /> PDF</a></Button>
          {!["DRAFT", "PENDING_APPROVAL", "CANCELLED"].includes(doc.status) && <Button variant="outline" onClick={() => setSendOpen(true)}><Send /> Send</Button>}
          {(can("revise") || can("markLost") || can("cancel") || can("close")) && (perms.edit || perms.cancel) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" aria-label="More actions">More <ChevronDown /></Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                {can("revise") && perms.edit && <DropdownMenuItem onSelect={() => void revise()}><GitBranch /> Revise (new revision)</DropdownMenuItem>}
                {can("markLost") && perms.edit && <DropdownMenuItem onSelect={() => setReason("markLost")}><XCircle /> Mark as lost</DropdownMenuItem>}
                {can("close") && perms.edit && <DropdownMenuItem onSelect={() => void act("close", () => docActionAction(doc.id, "close"), "Closed — remaining quantities will not be converted")}><CheckCheck /> Close (no further conversion)</DropdownMenuItem>}
                {can("cancel") && perms.cancel && <><DropdownMenuSeparator /><DropdownMenuItem className="text-danger" onSelect={() => setReason("cancel")}><Ban /> Cancel document</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <DocChainStrip nodes={nodes} onConvert={(t) => setConvertTo(t as SalesDocType)} />
      <NextBestActionBar actions={next} hint={hint} />
      {(busy || inv.busy) && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Working…</p>}
      {doc.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {doc.cancelledReason}</p>}
      {type === "CN" && money && <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">Credit note{money.parentInvoice && <> against <Link className="font-mono text-info hover:underline" href={`/money/invoices/${money.parentInvoice.id}`}>{money.parentInvoice.no}</Link></>}{money.creditNoteReason && <> — {money.creditNoteReason}</>}</p>}
      {type === "TI" && money && posted && Number(money.balance) > 0 && money.overdueDays > 0 && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{formatINR(money.balance)} overdue by {money.overdueDays} days.</p>}
      {doc.status === "LOST" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Lost: {doc.lostReason}</p>}
      {doc.status === "REVISED" && <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">This revision was superseded. {data.revisions[0] && <Link className="text-info hover:underline" href={data.revisions[0].href}>Open latest ({data.revisions[0].no})</Link>}</p>}
      {data.approvals.filter((a) => a.status === "REJECTED").slice(0, 1).map((a) => doc.status === "DRAFT" && <p key={a.id} className="rounded-md bg-accent-soft px-3 py-2 text-sm">Rejected by {a.decidedBy}: “{a.comment}”. Edit and submit again.</p>)}

      <Tabs defaultValue="lines">
        <TabsList>
          <TabsTrigger value="lines">Details</TabsTrigger>
          <TabsTrigger value="approvals">Approvals{pending.length > 0 && ` (${pending.length})`}</TabsTrigger>
          {type === "SO" && <TabsTrigger value="plan">Payment plan</TabsTrigger>}
          {type === "TI" && money && <TabsTrigger value="dispatch">Dispatch &amp; e-invoice</TabsTrigger>}
          {type === "TI" && money && posted && <TabsTrigger value="collection">Collection{Number(money.balance) > 0 && money.overdueDays > 0 ? " · overdue" : ""}</TabsTrigger>}
          {data.revisions.length > 1 && <TabsTrigger value="revisions">Revisions ({data.revisions.length})</TabsTrigger>}
          <TabsTrigger value="files">Files ({data.extras.attachments.length})</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="lines" className="space-y-4 pt-4">
          <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
            <AddressCard title="Bill to" a={doc.billingAddress} gstin={doc.billingGstin} name={doc.customerName} />
            <AddressCard title="Ship to / site" a={doc.shippingAddress} name={doc.customerName} />
            <div className="rounded-lg border border-border bg-surface p-3">
              <DL items={[
                ["Place of supply", `${doc.placeOfSupply} · ${doc.placeOfSupplyName}`],
                ["Tax", doc.isInterState ? "IGST (inter-state)" : "CGST + SGST"],
                ...(doc.validUntil ? [["Valid until", formatDate(doc.validUntil)] as [string, React.ReactNode]] : []),
                ...(doc.customerPoNo ? [["Customer PO", `${doc.customerPoNo}${doc.customerPoDate ? ` · ${formatDate(doc.customerPoDate)}` : ""}`] as [string, React.ReactNode]] : []),
                ...(doc.deliveryDate ? [["Delivery by", formatDate(doc.deliveryDate)] as [string, React.ReactNode]] : []),
                ["Contact", doc.contactName || "—"],
                ["Salesperson", doc.salesperson || "—"],
                ...(doc.approvedAt ? [["Approved", `${doc.approvedBy || "auto"} · ${formatDate(doc.approvedAt)}`] as [string, React.ReactNode]] : []),
              ]} />
            </div>
          </div>
          {doc.subject && <p className="text-sm"><span className="text-muted">Subject: </span>{doc.subject}</p>}
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr><th className="w-8 px-3 py-2">#</th><th className="px-3 py-2">Description</th><th className="px-3 py-2">HSN/SAC</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Disc</th><th className="px-3 py-2 text-right">GST</th><th className="px-3 py-2 text-right">Taxable</th>{["APPROVED", "SENT", "PARTIALLY_CONVERTED", "CONVERTED"].includes(doc.status) && <th className="px-3 py-2 text-right">Open qty</th>}</tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className="border-b border-border align-top last:border-0">
                    <td className="px-3 py-2 font-mono text-xs text-subtle">{l.lineNo}</td>
                    <td className="px-3 py-2"><span className="whitespace-pre-wrap">{l.description}</span></td>
                    <td className="px-3 py-2 font-mono text-xs">{l.hsnSac}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatIndianNumber(l.qty, Number(l.qty) % 1 ? 3 : 0)} <span className="text-xs text-muted">{l.uomCode}</span></td>
                    <td className="px-3 py-2 text-right"><Amount value={l.rate} /></td>
                    <td className="px-3 py-2 text-right font-mono text-xs">{Number(l.discountPct) ? `${Number(l.discountPct)}%` : "—"}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs">{Number(l.taxRatePct)}%</td>
                    <td className="px-3 py-2 text-right"><Amount value={l.taxableAmount} /></td>
                    {["APPROVED", "SENT", "PARTIALLY_CONVERTED", "CONVERTED"].includes(doc.status) && <td className={cn("px-3 py-2 text-right font-mono text-xs", Number(l.remaining) === 0 ? "text-subtle" : "")}>{formatIndianNumber(l.remaining, Number(l.remaining) % 1 ? 3 : 0)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
            <div className="space-y-3 text-sm @3xl:col-span-2">
              {[["Payment terms", doc.paymentTerms], ["Delivery terms", doc.deliveryTerms], ["Warranty", doc.warrantyTerms], ["Other terms", doc.otherTerms], ["Notes", doc.notes]].filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><SectionTitle>{k}</SectionTitle><p className="whitespace-pre-wrap text-muted">{v}</p></div>
              ))}
              {doc.internalNotes && <div className="rounded-md border border-dashed border-border p-2"><SectionTitle>Internal notes</SectionTitle><p className="whitespace-pre-wrap text-muted">{doc.internalNotes}</p></div>}
            </div>
            <div className="h-fit rounded-lg border border-border bg-surface p-4">
              <dl className="space-y-1.5 text-sm">
                <TRow k="Gross" v={doc.subtotal} />
                {Number(doc.discountTotal) > 0 && <TRow k="Discount" v={`-${doc.discountTotal}`} />}
                <TRow k="Taxable value" v={doc.taxableTotal} />
                {doc.isInterState ? <TRow k="IGST" v={doc.igstTotal} /> : <><TRow k="CGST" v={doc.cgstTotal} /><TRow k="SGST" v={doc.sgstTotal} /></>}
                {Number(doc.roundOff) !== 0 && <TRow k="Round off" v={doc.roundOff} />}
                <div className="flex justify-between border-t border-border pt-2 font-semibold"><dt>Grand total</dt><dd className="font-mono">{formatINR(doc.grandTotal)}</dd></div>
              </dl>
              <p className="mt-2 text-xs text-muted">{amountInWords(doc.grandTotal)}</p>
              {doc.estimatedMargin !== null && (
                <p className="mt-3 rounded-md bg-surface-2 px-2 py-1.5 text-xs text-muted">Est. margin <span className="font-mono text-foreground">{formatINR(doc.estimatedMargin)}</span> ({Number(doc.taxableTotal) ? ((Number(doc.estimatedMargin) / Number(doc.taxableTotal)) * 100).toFixed(1) : "0"}%) · visible to your role only</p>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="approvals" className="pt-4">
          {data.approvals.length === 0 ? <p className="text-sm text-muted">No approval was needed for this document.</p> : (
            <ul className="space-y-2">
              {data.approvals.map((a) => (
                <li key={a.id} className="rounded-lg border border-border bg-surface p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={a.status === "APPROVED" ? "success" : a.status === "REJECTED" ? "danger" : a.status === "PENDING" ? "attention" : "neutral"}>{a.status === "PENDING" ? "Waiting" : a.status.charAt(0) + a.status.slice(1).toLowerCase()}</Badge>
                    <span>{a.reason}</span>
                    <span className="ml-auto text-xs text-muted">Approver: {ROLE_NAME[a.approverRoleKey] ?? a.approverRoleKey}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted">Requested by {a.requestedBy || "—"} · {formatDateTime(a.createdAt)}{a.decidedAt && ` · decided by ${a.decidedBy} on ${formatDateTime(a.decidedAt)}`}</p>
                  {a.comment && <p className="mt-1 text-xs">“{a.comment}”</p>}
                  {a.status === "PENDING" && myPending.some((m) => m.id === a.id) && (
                    <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" onClick={() => setDecide({ id: a.id, approve: true })}><Check /> Approve</Button><Button size="sm" variant="outline" onClick={() => setDecide({ id: a.id, approve: false })}><X /> Reject</Button></div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        {type === "SO" && <TabsContent value="plan" className="pt-4"><MilestonesEditor docId={doc.id} grandTotal={doc.grandTotal} milestones={data.milestones} editable={perms.edit && !["CANCELLED", "CLOSED"].includes(doc.status)} /></TabsContent>}

        {type === "TI" && money && <TabsContent value="dispatch" className="pt-4"><InvoiceDispatchTab docId={doc.id} kind={doc.kind} status={doc.status} money={money} onOpen={setInvDialog} act={inv.act} /></TabsContent>}
        {type === "TI" && money && posted && <TabsContent value="collection" className="pt-4"><InvoiceCollectionTab docId={doc.id} customerId={doc.customerId} grandTotal={doc.grandTotal} money={money} onCreditNote={() => setInvDialog("creditNote")} /></TabsContent>}
        <TabsContent value="revisions" className="pt-4">
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.revisions.map((r) => (
              <li key={r.id}><Link href={r.href} className={cn("flex items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2", r.id === doc.id && "bg-selected")}><span className="font-mono">{r.no}</span><span className="font-mono text-xs text-muted">{formatDate(r.docDate)}</span><StatusPill status={statusLabel(type, r.status)} className="ml-auto" /><Amount value={r.grandTotal} className="w-32" /></Link></li>
            ))}
          </ul>
        </TabsContent>
        <TabsContent value="files" className="pt-4"><Attachments entity="SalesDoc" entityId={doc.id} items={data.extras.attachments} canEdit={perms.edit} /></TabsContent>
        <TabsContent value="history" className="pt-4"><HistoryList logs={data.extras.logs} /></TabsContent>
      </Tabs>

      <ConvertDialog key={convertTo ?? "none"} target={convertTo} onClose={() => setConvertTo(null)} docId={doc.id} sourceNo={doc.docNo} lines={lines} />
      <ReasonDialog kind={reason} onClose={() => setReason(null)} onConfirm={(text) => act(reason!, () => docActionAction(doc.id, reason!, text), reason === "cancel" ? "Document cancelled" : "Marked as lost")} />
      <DecideDialog d={decide} onClose={() => setDecide(null)} onConfirm={(comment) => act("decide", () => decideApprovalAction(decide!.id, decide!.approve, comment), decide!.approve ? "Approved" : "Rejected — sent back to draft")} />
      {type === "TI" && money && <InvoiceDialogs open={invDialog} onClose={() => setInvDialog(null)} docId={doc.id} docDate={doc.docDate} status={doc.status} money={money} lines={lines} act={inv.act} />}
      <SendDialog open={sendOpen} onOpenChange={setSendOpen} doc={doc} pdfHref={pdfHref} canMark={can("markSent") && perms.edit} onSent={() => act("send", () => docActionAction(doc.id, "markSent"), "Marked as sent")} />
    </div>
  );
}

function TRow({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><dt className="text-muted">{k}</dt><dd className="font-mono">{formatINR(v)}</dd></div>;
}

function AddressCard({ title, a, gstin, name }: { title: string; a: Record<string, string>; gstin?: string; name: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3 text-sm">
      <SectionTitle>{title}</SectionTitle>
      <p className="font-medium">{name}</p>
      <p className="text-muted">{[a.line1, a.line2, a.city, a.state && `${a.state} ${a.pincode ?? ""}`].filter(Boolean).join(", ")}</p>
      {(gstin || a.gstin) && <p className="mt-1 font-mono text-xs">GSTIN {gstin || a.gstin}</p>}
    </div>
  );
}

function ConvertDialog({ target, onClose, docId, sourceNo, lines }: { target: SalesDocType | null; onClose: () => void; docId: string; sourceNo: string; lines: ViewData["lines"] }) {
  const router = useRouter();
  const open = lines.filter((l) => Number(l.remaining) > 0);
  const [sel, setSel] = React.useState<Record<string, { on: boolean; qty: string }>>(() => Object.fromEntries(open.map((l) => [l.id, { on: true, qty: l.remaining }])));
  const [busy, setBusy] = React.useState(false);
  const partial = open.some((l) => !sel[l.id]?.on || sel[l.id]?.qty !== l.remaining);
  const invalid = open.some((l) => sel[l.id]?.on && (!/^\d+(\.\d{1,3})?$/.test(sel[l.id]!.qty) || Number(sel[l.id]!.qty) <= 0 || new Decimal(sel[l.id]!.qty).gt(l.remaining)));
  const go = async () => {
    setBusy(true);
    const selection = partial ? open.filter((l) => sel[l.id]?.on).map((l) => ({ lineId: l.id, qty: sel[l.id]!.qty })) : undefined;
    const r = await convertDocAction(docId, target!, selection);
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`${DOC_LABEL[target!]} draft created from ${sourceNo}`);
    router.push(r.data!.href);
  };
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={target ? `Convert to ${DOC_LABEL[target]?.toLowerCase()}` : ""} description="Customer, addresses, tax and terms are copied. Choose lines and quantities — you can convert the rest later." className="max-w-2xl">
        {open.length === 0 ? <p className="text-sm text-muted">Everything on this document has already been converted.</p> : (
          <div className="space-y-3">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="w-8" /><th className="py-1">Line</th><th className="py-1 text-right">Open</th><th className="w-28 py-1 text-right">Convert qty</th></tr></thead>
              <tbody>
                {open.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className="py-1.5"><Checkbox checked={!!sel[l.id]?.on} onCheckedChange={(v) => setSel((s) => ({ ...s, [l.id]: { ...s[l.id]!, on: !!v } }))} aria-label={`Include line ${l.lineNo}`} /></td>
                    <td className="max-w-80 truncate py-1.5">{l.description.split("\n")[0]}</td>
                    <td className="py-1.5 text-right font-mono text-xs">{l.remaining} {l.uomCode}</td>
                    <td className="py-1.5"><Input aria-label={`Quantity for line ${l.lineNo}`} className="h-8 text-right font-mono" disabled={!sel[l.id]?.on} value={sel[l.id]?.qty ?? ""} onChange={(e) => setSel((s) => ({ ...s, [l.id]: { ...s[l.id]!, qty: e.target.value } }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {invalid && <p role="alert" className="text-xs text-danger">Quantities must be more than 0 and not more than what is open.</p>}
            <div className="flex items-center justify-end gap-2">
              {partial && <span className="mr-auto text-xs text-muted">Partial conversion — the rest stays open on {sourceNo}.</span>}
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button variant="primary" disabled={busy || invalid || !open.some((l) => sel[l.id]?.on)} onClick={() => void go()}>{busy && <Loader2 className="animate-spin" />} Create draft</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({ kind, onClose, onConfirm }: { kind: "cancel" | "markLost" | null; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [pick, setPick] = React.useState(LOST_REASONS[0]!);
  const [text, setText] = React.useState("");
  const lost = kind === "markLost";
  const reason = lost ? (text ? `${pick} — ${text}` : pick) : text;
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={lost ? "Mark as lost" : "Cancel document"} description={lost ? "The reason feeds the win/loss report." : "Posted documents are never deleted. The reason is kept in the history."}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await onConfirm(reason); onClose(); setText(""); }}>
          {lost && <Field label="Reason" htmlFor="rs-pick"><NativeSelect id="rs-pick" value={pick} onChange={(e) => setPick(e.target.value)}>{LOST_REASONS.map((r) => <option key={r}>{r}</option>)}</NativeSelect></Field>}
          <Field label={lost ? "Details (optional)" : "Reason"} htmlFor="rs-text" required={!lost}><Textarea id="rs-text" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={!lost && text.trim().length < 3}>{lost ? "Mark lost" : "Cancel document"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DecideDialog({ d, onClose, onConfirm }: { d: { id: string; approve: boolean } | null; onClose: () => void; onConfirm: (comment: string) => Promise<void> }) {
  const [comment, setComment] = React.useState("");
  return (
    <Dialog open={!!d} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={d?.approve ? "Approve" : "Reject"} description={d?.approve ? "The document moves on; the requester is notified." : "The document goes back to draft with your comment."}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await onConfirm(comment); setComment(""); onClose(); }}>
          <Field label={d?.approve ? "Comment (optional)" : "What should change?"} htmlFor="dc-c" required={!d?.approve}><Textarea id="dc-c" autoFocus rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant={d?.approve ? "primary" : "danger"} disabled={!d?.approve && comment.trim().length < 3}>{d?.approve ? "Approve" : "Reject"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SendDialog({ open, onOpenChange, doc, pdfHref, canMark, onSent }: { open: boolean; onOpenChange: (v: boolean) => void; doc: ViewData["doc"]; pdfHref: string; canMark: boolean; onSent: () => Promise<void> }) {
  const label = DOC_LABEL[doc.docType] ?? "Document";
  const msg = `Dear Sir/Madam,\n\nPlease find our ${label.toLowerCase()} ${doc.docNo} dated ${formatDate(doc.docDate)} for ${formatINR(doc.grandTotal)}${doc.subject ? ` — ${doc.subject}` : ""}.\n\nThe PDF is attached.\n\nRegards,\nSumesh Petroleum Pvt Ltd`;
  const after = async () => { if (canMark) await onSent(); onOpenChange(false); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Send ${doc.docNo}`} description="Download the PDF and attach it — the message is ready to paste or opens pre-filled.">
        <div className="space-y-3">
          <Textarea aria-label="Message" rows={7} readOnly value={msg} className="text-xs" />
          <div className="grid grid-cols-3 gap-2">
            <Button variant="outline" asChild><a href={`${pdfHref}?download=1`}><FileDown /> PDF</a></Button>
            <Button variant="outline" onClick={() => { window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener"); void after(); }}><MessageSquare /> WhatsApp</Button>
            <Button variant="outline" onClick={() => { window.location.href = `mailto:?subject=${encodeURIComponent(`${label} ${doc.docNo} — Sumesh Petroleum`)}&body=${encodeURIComponent(msg)}`; void after(); }}><Mail /> Email</Button>
          </div>
          {canMark && <p className="text-xs text-muted">Opening WhatsApp or email marks the document as sent.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MilestonesEditor({ docId, grandTotal, milestones, editable }: { docId: string; grandTotal: string; milestones: ViewData["milestones"]; editable: boolean }) {
  const router = useRouter();
  const [rows, setRows] = React.useState(milestones.map((m) => ({ kind: m.kind, label: m.label, percent: String(Number(m.percent)), dueDays: m.dueDays })));
  const [busy, setBusy] = React.useState(false);
  const sum = rows.reduce((s, r) => s.add(/^\d+(\.\d+)?$/.test(r.percent) ? r.percent : 0), new Decimal(0));
  const dirty = JSON.stringify(rows) !== JSON.stringify(milestones.map((m) => ({ kind: m.kind, label: m.label, percent: String(Number(m.percent)), dueDays: m.dueDays })));
  const save = async () => {
    setBusy(true);
    const r = await saveMilestonesAction(docId, rows.map((x) => ({ ...x, dueDays: x.dueDays ?? null })));
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Payment plan saved");
    router.refresh();
  };
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-sm text-muted">How this order will be paid. Invoices and receipts (Phase 4) are matched against these milestones.</p>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted"><tr><th className="py-1">Milestone</th><th className="w-24 py-1 text-right">%</th><th className="w-28 py-1 text-right">Due (days)</th><th className="w-36 py-1 text-right">Amount</th><th className="w-24 py-1">Status</th><th className="w-10" /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              <td className="py-1.5 pr-2">{editable ? <Input aria-label={`Milestone ${i + 1} label`} className="h-8" value={r.label} onChange={(e) => setRows((s) => s.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} /> : r.label}</td>
              <td className="py-1.5">{editable ? <Input aria-label={`Milestone ${i + 1} percent`} className="h-8 text-right font-mono" value={r.percent} onChange={(e) => setRows((s) => s.map((x, j) => j === i ? { ...x, percent: e.target.value } : x))} /> : <span className="block text-right font-mono">{r.percent}%</span>}</td>
              <td className="py-1.5">{editable ? <Input aria-label={`Milestone ${i + 1} due days`} className="h-8 text-right font-mono" value={r.dueDays ?? ""} placeholder="on event" onChange={(e) => setRows((s) => s.map((x, j) => j === i ? { ...x, dueDays: e.target.value === "" ? null : Number(e.target.value) || 0 } : x))} /> : <span className="block text-right font-mono">{r.dueDays ?? "on event"}</span>}</td>
              <td className="py-1.5 text-right"><Amount value={new Decimal(grandTotal).mul(/^\d+(\.\d+)?$/.test(r.percent) ? r.percent : 0).div(100).toFixed(2)} /></td>
              <td className="py-1.5"><Badge><Clock className="size-3" /> {milestones[i]?.status === "PAID" ? "Paid" : "Pending"}</Badge></td>
              <td>{editable && rows.length > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Remove milestone ${i + 1}`} onClick={() => setRows((s) => s.filter((_, j) => j !== i))}><Trash2 /></Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-2">
        {editable && <Button size="sm" variant="ghost" onClick={() => setRows((s) => [...s, { kind: "OTHER", label: "", percent: "0", dueDays: null }])}><Plus /> Add milestone</Button>}
        <span className={cn("ml-auto font-mono text-sm", sum.eq(100) ? "text-success" : "text-danger")}>Total {sum.toString()}%</span>
        {editable && <Button size="sm" variant="primary" disabled={!dirty || busy || !sum.eq(100)} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />} Save plan</Button>}
      </div>
    </div>
  );
}
