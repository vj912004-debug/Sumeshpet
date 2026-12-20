"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Decimal from "decimal.js";
import { AlertTriangle, ArrowLeft, Award, Ban, Check, CheckCheck, ChevronDown, ClipboardCheck, GitBranch, Loader2, Pencil, Printer, Save, Send, ThumbsDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Checkbox, Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { DocChainStrip, type ChainNode } from "@/components/ui/doc-chain";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { PURCHASE_LABEL, PURCHASE_ROUTE, purchaseStatusLabel, TDS_SECTIONS, type PurchaseDocType } from "@/lib/purchase";
import { formatDate, formatDateTime, formatINR, formatIndianNumber } from "@/lib/format";
import { amountInWords } from "@/lib/amount-words";
import { awardRfqAction, convertPurchaseDocAction, purchaseDocAction, saveRfqQuotesAction, submitPurchaseDocAction } from "@/server/actions/buy";
import { decideApprovalAction } from "@/server/actions/sales";
import type { PurchaseViewData } from "@/server/queries/buy";
import { cn } from "@/lib/utils";

const ROLE_NAME: Record<string, string> = { owner: "the owner", accounts: "Accounts", purchase: "Purchase", production: "Production" };
const QTY = (v: string) => formatIndianNumber(v || "0", Number(v) % 1 ? 3 : 0);
const CC: Record<string, string> = { MFG: "Manufacturing", SERVICE: "Service", RENTAL: "Rental", ADMIN: "Admin" };

export function PurchaseDocView({ data }: { data: PurchaseViewData }) {
  const router = useRouter();
  const { doc, lines, perms } = data;
  const type = doc.docType as PurchaseDocType;
  const base = PURCHASE_ROUTE[type];
  const [busy, setBusy] = React.useState<string | null>(null);
  const [convertTo, setConvertTo] = React.useState<PurchaseDocType | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [decide, setDecide] = React.useState<{ id: string; approve: boolean } | null>(null);
  const [tab, setTab] = React.useState(type === "RFQ" && doc.status === "SENT" ? "quotes" : "lines");
  const pending = data.approvals.filter((a) => a.status === "PENDING");
  const myPending = pending.filter((a) => perms.approve && (perms.roleKey === "owner" || perms.roleKey === a.approverRoleKey));
  const can = (a: string) => data.actions.includes(a as never);
  const pdfHref = `/api/purchase/${doc.id}/pdf`;
  const priced = !data.hideRate && type !== "IND" && type !== "RFQ";

  const act = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(msg);
    router.refresh();
  };
  const submit = () => act("submit", async () => {
    const r = await submitPurchaseDocAction(doc.id);
    if (r.ok && r.data?.status === "PENDING_APPROVAL") toast.info(`Approval needed: ${r.data.approvalNeeded.join("; ")}`);
    return r;
  }, type === "RFQ" ? "RFQ sent to vendors" : type === "GRN" ? "GRN posted — stock updated" : type === "BILL" ? "Bill submitted" : "Submitted");

  const nodes: ChainNode[] = data.chain.map((c) => ({ type: c.type, docNo: c.docNo, href: c.href, current: c.current, status: c.statusText }));
  for (const c of data.conversions) if (!data.chain.some((x) => x.type === c.to && x.status !== "CANCELLED")) nodes.push({ type: c.to, convertLabel: c.label });

  const next: NextAction[] = [];
  if (doc.status === "DRAFT" && (perms.edit || perms.create)) {
    next.push({ label: type === "RFQ" ? "Send to vendors" : type === "GRN" ? "Post receipt" : "Submit", icon: Send, primary: true, onClick: () => void submit() });
    next.push({ label: "Edit", icon: Pencil, onClick: () => router.push(`${base}/${doc.id}/edit`) });
  }
  if (myPending.length) {
    next.push({ label: "Approve", icon: Check, primary: true, onClick: () => setDecide({ id: myPending[0]!.id, approve: true }) });
    next.push({ label: "Reject", icon: ThumbsDown, onClick: () => setDecide({ id: myPending[0]!.id, approve: false }) });
  }
  if (type === "RFQ" && doc.status === "SENT") {
    next.push({ label: data.quotes.length ? "Compare & award" : "Enter quotes", icon: Award, primary: true, onClick: () => setTab("quotes") });
  }
  if (type === "PO" && doc.status === "APPROVED" && can("markSent") && perms.edit) next.push({ label: "Mark sent to vendor", icon: Send, primary: true, onClick: () => void act("send", () => purchaseDocAction(doc.id, "markSent"), "Marked as sent") });
  if (["APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(doc.status)) data.conversions.forEach((c, i) => next.push({ label: c.label, icon: GitBranch, primary: i === 0 && !(type === "PO" && doc.status === "APPROVED"), onClick: () => setConvertTo(c.to) }));
  if (type === "GRN" && data.qc.some((q) => q.status === "PENDING") && perms.qc) next.push({ label: "Record incoming QC", icon: ClipboardCheck, onClick: () => router.push(`/make/qc?id=${data.qc.find((q) => q.status === "PENDING")!.id}`) });
  const hint = doc.status === "PENDING_APPROVAL" && !myPending.length ? `Waiting for ${pending.map((p) => ROLE_NAME[p.approverRoleKey] ?? p.approverRoleKey).join(", ")} to approve`
    : type === "GRN" && data.qc.some((q) => q.status === "PENDING") ? "Incoming QC is pending — only accepted quantity can be billed" : undefined;

  const vendorName = (id: string) => data.vendors.find((v) => v.id === id)?.label ?? data.quotes.find((q) => q.vendorId === id)?.vendorName ?? "Vendor";
  const showOpen = ["APPROVED", "SENT", "PARTIALLY_CONVERTED", "CONVERTED"].includes(doc.status) && data.conversions.length + (type === "RFQ" ? 0 : 1) > 0 && type !== "BILL";

  return (
    <div className="@container space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="ghost" size="icon-sm" aria-label="Back to list" asChild><Link href={base}><ArrowLeft /></Link></Button>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-lg font-semibold">{doc.docNo}</h1>
            <StatusPill status={purchaseStatusLabel(type, doc.status)} />
            {doc.matchStatus && <StatusPill status={({ MATCHED: "Matched", MISMATCH: "Mismatch", OVERRIDDEN: "Overridden", DIRECT: "Direct" } as Record<string, string>)[doc.matchStatus] ?? doc.matchStatus} />}
            {doc.isAiDrafted && <Badge tone="info">AI draft</Badge>}
            {doc.source !== "MANUAL" && <Badge tone="info">{doc.source === "MRP" ? "From MRP" : "Reorder"}</Badge>}
          </div>
          <p className="text-sm text-muted">
            {PURCHASE_LABEL[type]}{doc.vendorName && <> · <Link className="hover:underline" href={`/buy/vendors?id=${doc.vendorId}`}>{doc.vendorName}</Link></>} · {formatDate(doc.docDate)}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {priced && doc.grandTotal && <span className="mr-2 text-right"><span className="block text-xs text-muted">{type === "BILL" ? "Net payable" : "Grand total"}</span><span className="font-mono text-lg font-semibold">{formatINR(type === "BILL" ? doc.netPayable! : doc.grandTotal)}</span></span>}
          {doc.status === "DRAFT" && (perms.edit || perms.create) && <Button variant="outline" asChild><Link href={`${base}/${doc.id}/edit`}><Pencil /> Edit</Link></Button>}
          <Button variant="outline" asChild><a href={pdfHref} target="_blank" rel="noreferrer"><Printer /> PDF</a></Button>
          {(can("cancel") || can("close")) && (perms.edit || perms.cancel) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" aria-label="More actions">More <ChevronDown /></Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                {can("markSent") && perms.edit && type === "PO" && doc.status === "SENT" && <DropdownMenuItem onSelect={() => void act("send", () => purchaseDocAction(doc.id, "markSent"), "Marked as sent again")}><Send /> Mark sent again</DropdownMenuItem>}
                {can("close") && perms.edit && <DropdownMenuItem onSelect={() => void act("close", () => purchaseDocAction(doc.id, "close"), "Closed — the rest will not be received")}><CheckCheck /> Close (short-close)</DropdownMenuItem>}
                {can("cancel") && perms.cancel && <><DropdownMenuSeparator /><DropdownMenuItem className="text-danger" onSelect={() => setCancelOpen(true)}><Ban /> Cancel {type === "GRN" && doc.status === "APPROVED" ? "(reverses stock)" : "document"}</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      <DocChainStrip nodes={nodes} onConvert={(t) => setConvertTo(t as PurchaseDocType)} />
      <NextBestActionBar actions={next} hint={hint} />
      {busy && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Working…</p>}
      {doc.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {doc.cancelledReason}</p>}
      {data.approvals.filter((a) => a.status === "REJECTED").slice(0, 1).map((a) => doc.status === "DRAFT" && <p key={a.id} className="rounded-md bg-accent-soft px-3 py-2 text-sm">Rejected by {a.decidedBy}: “{a.comment}”. Edit and submit again.</p>)}
      {type === "BILL" && (doc.matchStatus === "MISMATCH" || doc.matchStatus === "OVERRIDDEN") && (
        <div className={cn("rounded-md px-3 py-2 text-sm", doc.matchStatus === "MISMATCH" ? "bg-danger-soft text-danger" : "bg-accent-soft")}>
          <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> {doc.matchStatus === "MISMATCH" ? "3-way match failed — the bill does not agree with the PO or the goods received." : "Match issues were approved and the bill was booked."}</p>
          <ul className="mt-1 list-disc pl-6 text-xs">{lines.filter((l) => l.match && !l.match.ok).flatMap((l) => l.match!.issues.map((i, k) => <li key={`${l.id}${k}`}>Line {l.lineNo}: {i}</li>))}</ul>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="lines">Details</TabsTrigger>
          {type === "RFQ" && <TabsTrigger value="quotes">Quotes ({new Set(data.quotes.map((q) => q.vendorId)).size}/{doc.rfqVendorIds.length})</TabsTrigger>}
          {type === "GRN" && <TabsTrigger value="qc">Incoming QC ({data.qc.length})</TabsTrigger>}
          {type === "BILL" && <TabsTrigger value="payments">Payments ({data.payments.length})</TabsTrigger>}
          <TabsTrigger value="approvals">Approvals{pending.length > 0 && ` (${pending.length})`}</TabsTrigger>
          <TabsTrigger value="files">Files ({data.extras.attachments.length})</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="lines" className="space-y-4 pt-4">
          <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
            {doc.vendorName ? (
              <div className="rounded-lg border border-border bg-surface p-3 text-sm">
                <SectionTitle>Vendor</SectionTitle>
                <p className="font-medium">{doc.vendorName} <span className="font-mono text-xs text-muted">{doc.vendorCode}</span></p>
                <p className="text-muted">{doc.vendorCity}</p>
                {doc.vendorGstin && <p className="mt-1 font-mono text-xs">GSTIN {doc.vendorGstin}</p>}
                {(doc.vendorPhone || doc.vendorEmail) && <p className="text-xs text-muted">{[doc.vendorPhone, doc.vendorEmail].filter(Boolean).join(" · ")}</p>}
              </div>
            ) : type === "RFQ" ? (
              <div className="rounded-lg border border-border bg-surface p-3 text-sm">
                <SectionTitle>Vendors asked</SectionTitle>
                {doc.rfqVendorIds.length ? <ul className="space-y-0.5">{doc.rfqVendorIds.map((v) => <li key={v}>{vendorName(v)}</li>)}</ul> : <p className="text-muted">None yet — edit the draft to pick vendors.</p>}
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-surface p-3 text-sm"><SectionTitle>Requested for</SectionTitle><p>{doc.workOrder ? <Link className="text-info hover:underline" href={`/make/work-orders/${doc.workOrder.id}`}>{doc.workOrder.docNo}</Link> : "Stores"}</p></div>
            )}
            <div className="rounded-lg border border-border bg-surface p-3 @3xl:col-span-2">
              <DL items={[
                ...(doc.requiredBy ? [["Needed by", formatDate(doc.requiredBy)] as [string, React.ReactNode]] : []),
                ...(doc.locationName ? [[type === "GRN" ? "Received into" : "Deliver to", doc.locationName] as [string, React.ReactNode]] : []),
                ...(type !== "IND" && type !== "RFQ" ? [["Tax", doc.isInterState ? "IGST (inter-state)" : "CGST + SGST"] as [string, React.ReactNode]] : []),
                ...(doc.challanNo ? [["Vendor challan", doc.challanNo] as [string, React.ReactNode]] : []),
                ...(doc.vehicleNo ? [["Vehicle", doc.vehicleNo] as [string, React.ReactNode]] : []),
                ...(type === "BILL" ? [["Vendor invoice", `${doc.vendorInvoiceNo}${doc.vendorInvoiceDate ? ` · ${formatDate(doc.vendorInvoiceDate)}` : ""}`] as [string, React.ReactNode], ["Due", doc.dueDate ? formatDate(doc.dueDate) : "—"] as [string, React.ReactNode], ["TDS", doc.tdsSection ? `${TDS_SECTIONS[doc.tdsSection]?.label ?? doc.tdsSection} · ${Number(doc.tdsRatePct)}%` : "None"] as [string, React.ReactNode]] : []),
                ...(doc.costCentre ? [["Cost centre", CC[doc.costCentre] ?? doc.costCentre] as [string, React.ReactNode]] : []),
                ...(doc.workOrder && doc.vendorName ? [["Work order", <Link key="wo" className="text-info hover:underline" href={`/make/work-orders/${doc.workOrder.id}`}>{doc.workOrder.docNo}</Link>] as [string, React.ReactNode]] : []),
                ...(doc.approvedAt ? [["Approved", formatDateTime(doc.approvedAt)] as [string, React.ReactNode]] : []),
                ...(doc.sentAt ? [["Sent", formatDateTime(doc.sentAt)] as [string, React.ReactNode]] : []),
              ]} />
            </div>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr>
                  <th className="w-8 px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">{type === "GRN" ? "Received" : "Qty"}</th>
                  {type === "GRN" && <><th className="px-3 py-2 text-right">Accepted</th><th className="px-3 py-2 text-right">Rejected</th><th className="px-3 py-2">QC</th></>}
                  {priced && <><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">GST</th><th className="px-3 py-2 text-right">Taxable</th></>}
                  {(type === "IND" || type === "RFQ") && <th className="px-3 py-2">Needed by</th>}
                  {showOpen && <th className="px-3 py-2 text-right">Open</th>}
                  <th className="px-3 py-2">From</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className={cn("border-b border-border align-top last:border-0", l.match && !l.match.ok && "bg-danger-soft/40")}>
                    <td className="px-3 py-2 font-mono text-xs text-subtle">{l.lineNo}</td>
                    <td className="px-3 py-2"><span className="block">{l.description}</span><span className="font-mono text-xs text-muted">{l.itemCode || "—"} · HSN {l.hsnSac}</span>{l.match && !l.match.ok && <span className="block text-xs text-danger">{l.match.issues.join(" ")}</span>}</td>
                    <td className="px-3 py-2 text-right font-mono">{QTY(l.qty)} <span className="text-xs text-muted">{l.uomCode}</span></td>
                    {type === "GRN" && <>
                      <td className="px-3 py-2 text-right font-mono">{QTY(l.acceptedQty)}</td>
                      <td className={cn("px-3 py-2 text-right font-mono", Number(l.rejectedQty) > 0 && "text-danger")}>{QTY(l.rejectedQty)}</td>
                      <td className="px-3 py-2">{l.qcStatus ? <StatusPill status={({ PENDING: "Pending", PASSED: "Pass", FAILED: "Fail", NOT_REQUIRED: "Not required" } as Record<string, string>)[l.qcStatus] ?? l.qcStatus} /> : null}</td>
                    </>}
                    {priced && <>
                      <td className="px-3 py-2 text-right"><Amount value={l.rate ?? "0"} />{l.sourceRate && Number(l.sourceRate) > 0 && l.sourceRate !== l.rate && <span className="block font-mono text-[11px] text-muted">PO {formatINR(l.sourceRate)}</span>}</td>
                      <td className="px-3 py-2 text-right font-mono text-xs">{Number(l.taxRatePct)}%</td>
                      <td className="px-3 py-2 text-right"><Amount value={l.taxableAmount ?? "0"} /></td>
                    </>}
                    {(type === "IND" || type === "RFQ") && <td className="px-3 py-2 font-mono text-xs">{l.requiredBy ? formatDate(l.requiredBy) : "—"}</td>}
                    {showOpen && <td className={cn("px-3 py-2 text-right font-mono text-xs", Number(l.remaining) === 0 && "text-subtle")}>{QTY(l.remaining)}</td>}
                    <td className="px-3 py-2 font-mono text-xs text-muted">{l.source || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
            <div className="space-y-3 text-sm @3xl:col-span-2">
              {[["Payment terms", doc.paymentTerms], ["Delivery terms", doc.deliveryTerms], ["Notes", doc.notes]].filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><SectionTitle>{k}</SectionTitle><p className="whitespace-pre-wrap text-muted">{v}</p></div>
              ))}
              {data.hideRate && type !== "IND" && type !== "RFQ" && <p className="text-xs text-muted">Rates and values are hidden for your role.</p>}
            </div>
            {priced && doc.grandTotal && (
              <div className="h-fit rounded-lg border border-border bg-surface p-4">
                <dl className="space-y-1.5 text-sm">
                  <TRow k="Taxable value" v={doc.taxableTotal!} />
                  {doc.isInterState ? <TRow k="IGST" v={doc.igstTotal!} /> : <><TRow k="CGST" v={doc.cgstTotal!} /><TRow k="SGST" v={doc.sgstTotal!} /></>}
                  {Number(doc.roundOff) !== 0 && <TRow k="Round off" v={doc.roundOff!} />}
                  <div className="flex justify-between border-t border-border pt-2 font-semibold"><dt>Grand total</dt><dd className="font-mono">{formatINR(doc.grandTotal)}</dd></div>
                  {type === "BILL" && <>
                    <TRow k={`TDS ${doc.tdsSection} @ ${Number(doc.tdsRatePct)}%`} v={`-${doc.tdsAmount}`} />
                    <div className="flex justify-between font-semibold"><dt>Net payable</dt><dd className="font-mono">{formatINR(doc.netPayable!)}</dd></div>
                    <TRow k="Paid" v={doc.paidAmount!} />
                    <div className="flex justify-between border-t border-border pt-2"><dt className="font-medium">Balance</dt><dd className={cn("font-mono font-semibold", Number(doc.balance) > 0 && "text-danger")}>{formatINR(doc.balance!)}</dd></div>
                  </>}
                </dl>
                <p className="mt-2 text-xs text-muted">{amountInWords(type === "BILL" ? doc.netPayable! : doc.grandTotal)}</p>
              </div>
            )}
          </div>
        </TabsContent>

        {type === "RFQ" && <TabsContent value="quotes" className="pt-4"><QuoteGrid data={data} vendorName={vendorName} /></TabsContent>}

        {type === "GRN" && (
          <TabsContent value="qc" className="pt-4">
            {data.qc.length === 0 ? <p className="text-sm text-muted">No incoming inspection is needed for these items{doc.status === "DRAFT" ? " — inspections are created when the GRN is posted" : ""}.</p> : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {data.qc.map((q) => (
                  <li key={q.id}><Link href={`/make/qc?id=${q.id}`} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
                    <span className="font-mono text-xs">{q.docNo}</span><span className="min-w-0 flex-1 truncate">{q.itemName}</span>
                    <span className="font-mono text-xs text-muted">{QTY(q.qtyInspected)} inspected · {QTY(q.qtyAccepted)} ok · {QTY(q.qtyRejected)} rejected</span>
                    <StatusPill status={q.status === "PENDING" ? "Pending" : q.result === "PASS" ? "Pass" : q.result === "FAIL" ? "Fail" : "Conditional"} />
                  </Link></li>
                ))}
              </ul>
            )}
          </TabsContent>
        )}

        {type === "BILL" && (
          <TabsContent value="payments" className="pt-4">
            {data.payments.length === 0 ? <p className="text-sm text-muted">No payment is allocated to this bill yet. Pay it from Money → Payments.</p> : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {data.payments.map((p) => (
                  <li key={p.id}><Link href={`/money/payments?id=${p.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2"><span className="font-mono text-xs">{p.docNo}</span><span className="font-mono text-xs text-muted">{formatDate(p.date)}</span><StatusPill status={p.status === "POSTED" ? "Posted" : "Cancelled"} className="ml-auto" />{p.amount && <Amount value={p.amount} className="w-32" />}</Link></li>
                ))}
              </ul>
            )}
          </TabsContent>
        )}

        <TabsContent value="approvals" className="pt-4">
          {data.approvals.length === 0 ? <p className="text-sm text-muted">No approval was needed for this document.</p> : (
            <ul className="space-y-2">
              {data.approvals.map((a) => (
                <li key={a.id} className="rounded-lg border border-border bg-surface p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={a.status === "APPROVED" ? "success" : a.status === "REJECTED" ? "danger" : "attention"}>{a.status === "PENDING" ? "Waiting" : a.status.charAt(0) + a.status.slice(1).toLowerCase()}</Badge>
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
        <TabsContent value="files" className="pt-4"><Attachments entity="PurchaseDoc" entityId={doc.id} items={data.extras.attachments} canEdit={perms.edit || perms.create} /></TabsContent>
        <TabsContent value="history" className="pt-4"><HistoryList logs={data.extras.logs} /></TabsContent>
      </Tabs>

      <ConvertDialog key={convertTo ?? "none"} target={convertTo} onClose={() => setConvertTo(null)} data={data} />
      <CancelDialog open={cancelOpen} onClose={() => setCancelOpen(false)} grnPosted={type === "GRN" && doc.status === "APPROVED"} onConfirm={(r) => act("cancel", () => purchaseDocAction(doc.id, "cancel", r), "Cancelled")} />
      <DecideDialog d={decide} onClose={() => setDecide(null)} onConfirm={(c) => act("decide", () => decideApprovalAction(decide!.id, decide!.approve, c), decide!.approve ? "Approved" : "Rejected — sent back to draft")} />
    </div>
  );
}

function TRow({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><dt className="text-muted">{k}</dt><dd className="font-mono">{formatINR(v)}</dd></div>;
}

/** Side-by-side vendor rates per line; lowest is highlighted and pre-selected for the award. */
function QuoteGrid({ data, vendorName }: { data: PurchaseViewData; vendorName: (id: string) => string }) {
  const router = useRouter();
  const { doc, lines, perms } = data;
  const vendors = doc.rfqVendorIds;
  const editable = doc.status === "SENT" && perms.edit;
  const key = (v: string, l: string) => `${v}:${l}`;
  const [rates, setRates] = React.useState<Record<string, string>>(() => Object.fromEntries(data.quotes.map((q) => [key(q.vendorId, q.lineId), q.rate ?? ""])));
  const [lead, setLead] = React.useState<Record<string, string>>(() => Object.fromEntries(vendors.map((v) => [v, String(data.quotes.find((q) => q.vendorId === v)?.leadDays ?? "")])));
  const lowest = (lineId: string) => {
    let best: string | null = null;
    for (const v of vendors) { const r = Number(rates[key(v, lineId)] || 0); if (r > 0 && (best === null || r < Number(rates[key(best, lineId)]))) best = v; }
    return best;
  };
  const [award, setAward] = React.useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, data.quotes.find((q) => q.lineId === l.id && q.isAwarded)?.vendorId ?? ""])));
  const [busy, setBusy] = React.useState(false);
  const dirty = JSON.stringify(rates) !== JSON.stringify(Object.fromEntries(data.quotes.map((q) => [key(q.vendorId, q.lineId), q.rate ?? ""])));
  const total = (v: string) => lines.reduce((s, l) => s.add(new Decimal(rates[key(v, l.id)] || 0).mul(l.qty)), new Decimal(0));
  const bad = Object.values(rates).some((r) => r !== "" && !/^\d+(\.\d{1,2})?$/.test(r));

  const save = async () => {
    setBusy(true);
    const r = await saveRfqQuotesAction(doc.id, vendors.flatMap((v) => lines.map((l) => ({ vendorId: v, lineId: l.id, rate: rates[key(v, l.id)] ?? "", leadDays: lead[v] ? Number(lead[v]) : null }))));
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Quotes saved");
    router.refresh();
  };
  const awardNow = async () => {
    const picks = lines.map((l) => ({ lineId: l.id, vendorId: award[l.id] || lowest(l.id) || "" })).filter((a) => a.vendorId);
    if (!picks.length) return void toast.error("Enter at least one quote first.");
    setBusy(true);
    if (dirty) { const s = await saveRfqQuotesAction(doc.id, vendors.flatMap((v) => lines.map((l) => ({ vendorId: v, lineId: l.id, rate: rates[key(v, l.id)] ?? "", leadDays: lead[v] ? Number(lead[v]) : null })))); if (!s.ok) { setBusy(false); return void toast.error(s.error); } }
    const r = await awardRfqAction(doc.id, picks);
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`Awarded — ${r.data!.purchaseOrders.map((p) => p.docNo).join(", ")} created as draft`);
    router.refresh();
  };

  if (!vendors.length) return <p className="text-sm text-muted">Pick vendors on the draft and send the RFQ first.</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{editable ? "Type each vendor's rate per unit (before GST). The lowest rate per line is highlighted and chosen for the award unless you pick another." : doc.status === "CONVERTED" ? "Awarded vendors are ticked." : "Send the RFQ to enter quotes."}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-border text-left text-xs text-muted">
            <tr><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Qty</th>{vendors.map((v) => <th key={v} className="px-3 py-2 text-right">{vendorName(v)}</th>)}</tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const low = lowest(l.id);
              return (
                <tr key={l.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-2">{l.description}<span className="block font-mono text-xs text-muted">{l.itemCode}</span></td>
                  <td className="px-3 py-2 text-right font-mono">{QTY(l.qty)} <span className="text-xs text-muted">{l.uomCode}</span></td>
                  {vendors.map((v) => {
                    const k = key(v, l.id);
                    const chosen = (award[l.id] || low) === v && !!rates[k];
                    return (
                      <td key={v} className={cn("px-2 py-1.5 text-right", low === v && "bg-success-soft/50")}>
                        <div className="flex items-center justify-end gap-1.5">
                          {editable ? <Input aria-label={`Rate from ${vendorName(v)} for line ${l.lineNo}`} className="h-8 w-28 text-right font-mono" value={rates[k] ?? ""} onChange={(e) => setRates((s) => ({ ...s, [k]: e.target.value }))} placeholder="—" />
                            : <span className="font-mono">{rates[k] ? formatINR(rates[k]!) : "—"}</span>}
                          {(editable || doc.status === "CONVERTED") && rates[k] && (
                            <input type="radio" name={`award-${l.id}`} aria-label={`Award line ${l.lineNo} to ${vendorName(v)}`} disabled={!editable || !perms.awardPo} checked={doc.status === "CONVERTED" ? !!data.quotes.find((q) => q.lineId === l.id && q.vendorId === v)?.isAwarded : chosen} onChange={() => setAward((s) => ({ ...s, [l.id]: v }))} className="size-4 accent-[var(--color-foreground)]" />
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="bg-surface-2/60">
              <td className="px-3 py-2 text-xs text-muted" colSpan={2}>Lead time (days) · total</td>
              {vendors.map((v) => (
                <td key={v} className="px-2 py-1.5 text-right">
                  <div className="flex items-center justify-end gap-2">
                    {editable ? <Input aria-label={`Lead days for ${vendorName(v)}`} className="h-8 w-16 text-right font-mono" value={lead[v] ?? ""} onChange={(e) => setLead((s) => ({ ...s, [v]: e.target.value.replace(/\D/g, "") }))} placeholder="days" /> : <span className="font-mono text-xs">{lead[v] ? `${lead[v]} d` : ""}</span>}
                    <span className="font-mono text-xs">{formatINR(total(v).toFixed(2))}</span>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {bad && <p role="alert" className="text-xs text-danger">Rates must be amounts like 1250 or 1250.50.</p>}
      {editable && (
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy || !dirty || bad} onClick={() => void save()}><Save /> Save quotes</Button>
          {perms.awardPo && <Button variant="primary" disabled={busy || bad} onClick={() => void awardNow()}>{busy && <Loader2 className="animate-spin" />}<Award /> Award &amp; create POs</Button>}
        </div>
      )}
    </div>
  );
}

function ConvertDialog({ target, onClose, data }: { target: PurchaseDocType | null; onClose: () => void; data: PurchaseViewData }) {
  const router = useRouter();
  const { doc, lines } = data;
  const open = lines.filter((l) => Number(l.remaining) > 0);
  const [sel, setSel] = React.useState<Record<string, { on: boolean; qty: string }>>(() => Object.fromEntries(open.map((l) => [l.id, { on: true, qty: l.remaining }])));
  const [vendorId, setVendorId] = React.useState(doc.vendorId ?? "");
  const [rfqVendors, setRfqVendors] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const needVendor = target === "PO" && !doc.vendorId;
  const partial = open.some((l) => !sel[l.id]?.on || sel[l.id]?.qty !== l.remaining);
  const invalid = open.some((l) => sel[l.id]?.on && (!/^\d+(\.\d{1,3})?$/.test(sel[l.id]!.qty) || Number(sel[l.id]!.qty) <= 0 || new Decimal(sel[l.id]!.qty).gt(l.remaining)));
  const go = async () => {
    setBusy(true);
    const selection = partial ? open.filter((l) => sel[l.id]?.on).map((l) => ({ lineId: l.id, qty: sel[l.id]!.qty })) : undefined;
    const r = await convertPurchaseDocAction(doc.id, target!, { selection, vendorId: needVendor ? vendorId : undefined, rfqVendorIds: target === "RFQ" ? rfqVendors : undefined });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`${PURCHASE_LABEL[target!]} draft created from ${doc.docNo}`);
    router.push(target === "GRN" || target === "BILL" ? `${r.data!.href}/edit` : r.data!.href);
  };
  const desc = target === "GRN" ? "Enter what actually arrived. Rejected quantity at the gate can be entered on the draft." : target === "BILL" ? "Only quantity accepted at QC can be billed. Enter the vendor's invoice number on the draft." : target === "RFQ" ? "Pick the vendors to ask; you enter their quotes on the RFQ." : "Choose lines and quantities — the rest stays open.";
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={target ? PURCHASE_LABEL[target] + " from " + doc.docNo : ""} description={desc} className="max-w-2xl">
        {open.length === 0 ? <p className="text-sm text-muted">Everything on this document has already been carried forward.</p> : (
          <div className="space-y-3">
            {needVendor && <Field label="Vendor" required><Combobox aria-label="Vendor" value={vendorId} onChange={setVendorId} options={data.vendors.map((v) => ({ value: v.id, label: v.label, hint: v.hint }))} placeholder="Pick the vendor" /></Field>}
            {target === "RFQ" && (
              <Field label="Vendors to ask" required hint="Two or three vendors give a fair comparison.">
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                  {data.vendors.map((v) => (
                    <label key={v.id} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox checked={rfqVendors.includes(v.id)} onCheckedChange={(c) => setRfqVendors((s) => (c ? [...s, v.id] : s.filter((x) => x !== v.id)))} aria-label={v.label} />
                      <span>{v.label}</span><span className="truncate text-xs text-muted">{v.hint}</span>
                    </label>
                  ))}
                </div>
              </Field>
            )}
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="w-8" /><th className="py-1">Line</th><th className="py-1 text-right">Open</th><th className="w-28 py-1 text-right">Qty</th></tr></thead>
              <tbody>
                {open.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className="py-1.5"><Checkbox checked={!!sel[l.id]?.on} onCheckedChange={(v) => setSel((s) => ({ ...s, [l.id]: { ...s[l.id]!, on: !!v } }))} aria-label={`Include line ${l.lineNo}`} /></td>
                    <td className="max-w-80 truncate py-1.5">{l.description}</td>
                    <td className="py-1.5 text-right font-mono text-xs">{l.remaining} {l.uomCode}</td>
                    <td className="py-1.5"><Input aria-label={`Quantity for line ${l.lineNo}`} className="h-8 text-right font-mono" disabled={!sel[l.id]?.on} value={sel[l.id]?.qty ?? ""} onChange={(e) => setSel((s) => ({ ...s, [l.id]: { ...s[l.id]!, qty: e.target.value } }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {invalid && <p role="alert" className="text-xs text-danger">Quantities must be more than 0 and not more than what is open.</p>}
            <div className="flex items-center justify-end gap-2">
              {partial && <span className="mr-auto text-xs text-muted">Partial — the rest stays open on {doc.docNo}.</span>}
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button variant="primary" disabled={busy || invalid || !open.some((l) => sel[l.id]?.on) || (needVendor && !vendorId) || (target === "RFQ" && rfqVendors.length === 0)} onClick={() => void go()}>{busy && <Loader2 className="animate-spin" />} Create draft</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ open, onClose, onConfirm, grnPosted }: { open: boolean; onClose: () => void; onConfirm: (r: string) => Promise<void>; grnPosted: boolean }) {
  const [text, setText] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Cancel document" description={grnPosted ? "The stock received on this GRN is taken back out. Documents are never deleted." : "Documents are never deleted. The reason is kept in the history."}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await onConfirm(text); setText(""); onClose(); }}>
          <Field label="Reason" htmlFor="pc-r" required><Textarea id="pc-r" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={text.trim().length < 3}>Cancel document</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DecideDialog({ d, onClose, onConfirm }: { d: { id: string; approve: boolean } | null; onClose: () => void; onConfirm: (comment: string) => Promise<void> }) {
  const [comment, setComment] = React.useState("");
  return (
    <Dialog open={!!d} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={d?.approve ? "Approve" : "Reject"} description={d?.approve ? "The document moves on; the requester is notified." : "The document goes back to draft with your comment."}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await onConfirm(comment); setComment(""); onClose(); }}>
          <Field label={d?.approve ? "Comment (optional)" : "What should change?"} htmlFor="pd-c" required={!d?.approve}><Textarea id="pd-c" autoFocus rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant={d?.approve ? "primary" : "danger"} disabled={!d?.approve && comment.trim().length < 3}>{d?.approve ? "Approve" : "Reject"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
