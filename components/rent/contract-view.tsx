"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Ban, CalendarPlus, CheckCircle2, FileDown, IndianRupee, Lock, MoreHorizontal, Pencil, ReceiptText, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { DocNo } from "@/components/ui/misc";
import { DocChainStrip, type ChainNode } from "@/components/ui/doc-chain";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { DispatchDialog, ReturnDialog, ExtendContractDialog, DepositDialog, CancelContractDialog } from "./contract-dialogs";
import { CONTRACT_STATUS_LABEL, CONTRACT_LINE_LABEL } from "@/lib/rent-serve";
import { BASIS_LABEL, type Basis } from "@/lib/rental-billing";
import { statusLabel } from "@/lib/doc-status";
import { formatDate, formatINR } from "@/lib/format";
import { addDays, todayIst } from "@/lib/dates";
import { contractAction, generateRunAction } from "@/server/actions/rent";
import type { ContractDetail } from "@/server/queries/rent";
import { cn } from "@/lib/utils";

type Open = null | "dispatch" | "return" | "extend" | "cancel" | "RECEIVE" | "REFUND" | "DEDUCT";
const addr = (a: Record<string, string | null>) => [a.label, a.line1, a.line2, `${a.city ?? ""} ${a.pincode ?? ""}`, a.state].filter(Boolean).join(", ");

export function ContractView({ data, compact = false }: { data: ContractDetail; compact?: boolean }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [open, setOpen] = React.useState<Open>(null);
  const c = data.contract;
  const p = data.perms;
  const booked = data.lines.filter((l) => l.status === "BOOKED");
  const onSite = data.lines.filter((l) => l.status === "DISPATCHED");
  const allReturned = data.lines.length > 0 && data.lines.every((l) => l.status === "RETURNED" || l.status === "CANCELLED");
  const openDamages = data.damages.filter((d) => d.status === "ASSESSED");
  const held = Number(c.depositHeld);

  const confirm = () => run(() => contractAction(c.id, { op: "confirm" }), { success: "Confirmed — machines booked" });
  const close = () => run(() => contractAction(c.id, { op: "close" }), { success: "Contract closed" });
  const billNow = async () => {
    const today = todayIst();
    const starts = data.lines.filter((l) => l.dispatchedAt).map((l) => (l.billedUpTo ? addDays(l.billedUpTo, 1) : l.dispatchedAt!));
    const from = starts.sort()[0] ?? today;
    const r = await run(() => generateRunAction(from > today ? today : from, today, [c.id]), { success: (d) => (d?.created.length ? `Invoice draft ${d.created[0]!.docNo} created` : d?.skipped[0]?.reason ?? "Nothing to bill") });
    if (r && r.created[0]) router.push(`/money/invoices/${r.created[0].id}`);
  };

  const actions: NextAction[] = [];
  let hint: string | undefined;
  if (c.status === "DRAFT" && p.approve) { actions.push({ label: "Confirm & book machines", icon: CheckCircle2, primary: true, onClick: confirm }); hint = "Confirming books the machines; clashes are checked first"; }
  if (c.status === "DRAFT" && p.edit) actions.push({ label: "Edit", icon: Pencil, onClick: () => router.push(`/rent/contracts/${c.id}/edit`) });
  if (["CONFIRMED", "ACTIVE"].includes(c.status) && booked.length && p.edit) { actions.push({ label: `Dispatch${booked.length > 1 ? ` (${booked.length})` : ""}`, icon: ArrowUpFromLine, primary: true, onClick: () => setOpen("dispatch") }); hint = `Dispatch due ${formatDate(c.startDate)}`; }
  if (c.status === "ACTIVE" && onSite.length && p.edit) { actions.push({ label: "Record return", icon: ArrowDownToLine, primary: !booked.length && c.overdue, onClick: () => setOpen("return") }); actions.push({ label: "Extend", icon: CalendarPlus, onClick: () => setOpen("extend") }); }
  if (c.overdue) hint = `Return overdue since ${formatDate(c.currentEndDate)} — record the return or extend`;
  if (Number(c.depositAmount) > Number(c.depositReceived) && ["CONFIRMED", "ACTIVE"].includes(c.status) && p.edit && actions.length < 3) actions.push({ label: "Deposit received", icon: IndianRupee, onClick: () => setOpen("RECEIVE") });
  if (c.status === "ACTIVE" && allReturned) {
    if (data.blockers.length === 0 && p.edit) { actions.push({ label: "Close contract", icon: Lock, primary: true, onClick: close }); hint = "Everything is returned, billed and settled"; }
    else {
      hint = data.blockers[0];
      if (data.blockers.some((b) => b.includes("invoiced")) && p.billing) actions.push({ label: "Bill up to return", icon: ReceiptText, primary: true, onClick: billNow });
      if (openDamages.length && held > 0 && p.edit) actions.push({ label: "Deduct damage", icon: Wrench, onClick: () => setOpen("DEDUCT") });
      if (held > 0 && !openDamages.length && p.edit) actions.push({ label: "Refund deposit", icon: IndianRupee, onClick: () => setOpen("REFUND") });
    }
  }

  const chain: ChainNode[] = data.chain.map((e) => ({ type: e.type, docNo: e.docNo, href: e.href, status: e.statusText, current: e.id === c.id }));

  return (
    <div className="space-y-4">
      {!compact && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2"><h1 className="font-mono text-lg font-semibold">{c.docNo}</h1><StatusPill status={c.overdue ? "Overdue" : CONTRACT_STATUS_LABEL[c.status]!} />{c.overdue && <Badge tone="danger"><AlertTriangle className="size-3" /> Return overdue</Badge>}</div>
            <p className="mt-0.5 text-sm"><Link href={`/sell/customers?id=${c.customerId}`} className="font-medium hover:underline">{c.customerName}</Link><span className="text-muted"> · site {c.siteAddress.city} · {formatDate(c.startDate)} → {formatDate(c.currentEndDate)}</span></p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild><a href={`/api/rent/contracts/${c.id}/pdf`} target="_blank" rel="noreferrer"><FileDown /> Agreement PDF</a></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon-sm" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                {c.status === "DRAFT" && p.edit && <DropdownMenuItem onSelect={() => router.push(`/rent/contracts/${c.id}/edit`)}><Pencil /> Edit draft</DropdownMenuItem>}
                {["CONFIRMED", "ACTIVE"].includes(c.status) && p.edit && <DropdownMenuItem onSelect={() => setOpen("RECEIVE")}><IndianRupee /> Record deposit</DropdownMenuItem>}
                {held > 0 && p.edit && <DropdownMenuItem onSelect={() => setOpen("REFUND")}><IndianRupee /> Refund deposit</DropdownMenuItem>}
                {openDamages.length > 0 && held > 0 && p.edit && <DropdownMenuItem onSelect={() => setOpen("DEDUCT")}><Wrench /> Deduct damage from deposit</DropdownMenuItem>}
                {c.status === "ACTIVE" && p.billing && <DropdownMenuItem onSelect={billNow}><ReceiptText /> Bill this month to date</DropdownMenuItem>}
                {p.serviceCall && onSite.length > 0 && <DropdownMenuItem onSelect={() => router.push(`/serve/calls?new=1&rentalMachine=${onSite[0]!.machineId}&customer=${c.customerId}`)}><Wrench /> Report breakdown</DropdownMenuItem>}
                {["DRAFT", "CONFIRMED"].includes(c.status) && p.cancel && <><DropdownMenuSeparator /><DropdownMenuItem className="text-danger" onSelect={() => setOpen("cancel")}><Ban /> Cancel contract</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}
      {chain.length > 1 && <DocChainStrip nodes={chain} />}
      <NextBestActionBar actions={busy ? [] : actions} hint={hint} />
      {data.blockers.length > 1 && c.status === "ACTIVE" && allReturned && (
        <ul className="space-y-1 rounded-lg border border-accent/40 bg-accent-soft/40 px-3 py-2 text-xs text-accent-text">{data.blockers.map((b) => <li key={b}>• {b}</li>)}</ul>
      )}
      {c.status === "CANCELLED" && c.cancelledReason && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {c.cancelledReason}</p>}

      <Tabs defaultValue="overview">
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="challans">Challans <span className="ml-1 font-mono text-subtle">{data.challans.length}</span></TabsTrigger>
          <TabsTrigger value="invoices">Invoices <span className="ml-1 font-mono text-subtle">{data.invoices.length}</span></TabsTrigger>
          <TabsTrigger value="deposit">Deposit & damage</TabsTrigger>
          {data.amendments.length > 0 && <TabsTrigger value="amend">Amendments <span className="ml-1 font-mono text-subtle">{data.amendments.length}</span></TabsTrigger>}
          {data.pnl && <TabsTrigger value="pnl">P&amp;L</TabsTrigger>}
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4 pt-4">
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-3 py-2 text-left font-medium">Machine</th><th className="px-3 py-2 text-right font-medium">Rate {BASIS_LABEL[c.billingBasis as Basis]}</th><th className="px-3 py-2 text-left font-medium">Status</th><th className="px-3 py-2 text-left font-medium">On site</th><th className="px-3 py-2 text-left font-medium">Billed to</th></tr></thead>
              <tbody>
                {data.lines.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className="px-3 py-2"><Link href={`/rent/fleet?id=${l.machineId}`} className="hover:underline"><DocNo className="font-semibold">{l.machineCode}</DocNo></Link> <span className="text-muted">{l.description}</span><div className="text-xs text-subtle">Sr. {l.serialNo}</div></td>
                    <td className="px-3 py-2 text-right"><Amount value={l.rate} /></td>
                    <td className="px-3 py-2"><StatusPill status={CONTRACT_LINE_LABEL[l.status]!} /></td>
                    <td className="px-3 py-2 font-mono text-xs">{l.dispatchedAt ? `${formatDate(l.dispatchedAt)} → ${l.returnedAt ? formatDate(l.returnedAt) : "…"}` : "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{l.billedUpTo ? formatDate(l.billedUpTo) : "—"}{l.minChargeBilled && <span className="ml-1 text-subtle">+min</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.accrued && Number(data.accrued.taxable) > 0 && (
            <div className="rounded-lg border border-border bg-surface-2 p-3">
              <p className="text-xs font-medium text-muted">Earned, not yet invoiced (to today)</p>
              <p className="mt-0.5 font-mono text-lg font-semibold">{formatINR(data.accrued.taxable, 0)} <span className="text-xs font-normal text-muted">+ GST</span></p>
              <ul className="mt-1 space-y-0.5 text-xs text-muted">{data.accrued.lines.map((l, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate">{l.description.split("\n")[0]}</span><span className="font-mono">{formatINR(l.amount, 0)}</span></li>)}</ul>
            </div>
          )}
          <DL cols={compact ? 2 : 3} items={[
            ["Billing", `${BASIS_LABEL[c.billingBasis as Basis]} · min. ${c.minDays} days`],
            ["Original period", `${formatDate(c.startDate)} → ${formatDate(c.endDate)}`],
            ["Current end", <span key="e" className={cn(c.overdue && "font-medium text-danger")}>{formatDate(c.currentEndDate)}</span>],
            ["Customer PO", c.customerPoNo ? `${c.customerPoNo}${c.customerPoDate ? ` · ${formatDate(c.customerPoDate)}` : ""}` : "—"],
            ["Deposit", `${formatINR(c.depositAmount, 0)} · held ${formatINR(c.depositHeld, 0)}`],
            ["Transport", `${formatINR(c.transportCharges, 0)}${c.transportBilled ? " · billed" : ""}`],
            ["Operator", c.operatorRequired ? `${formatINR(c.operatorDayRate, 0)} per machine-day` : "Not required"],
            ["Place of supply", `${c.placeOfSupply} · ${c.isInterState ? "IGST" : "CGST + SGST"}`],
            ["GSTIN", <DocNo key="g">{c.billingGstin ?? "Unregistered"}</DocNo>],
          ]} />
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div><SectionTitle>Bill to</SectionTitle><p className="text-muted">{addr(c.billingAddress)}</p></div>
            <div><SectionTitle>Site</SectionTitle><p className="text-muted">{addr(c.siteAddress)}</p>{c.contactName && <p className="text-xs text-subtle">Contact: {c.contactName}</p>}</div>
          </div>
          {c.terms && <div><SectionTitle>Terms</SectionTitle><p className="whitespace-pre-line text-sm text-muted">{c.terms}</p></div>}
        </TabsContent>

        <TabsContent value="challans" className="space-y-2 pt-4">
          {data.challans.length === 0 ? <p className="text-sm text-muted">No challans yet. Dispatch creates the delivery challan; a return creates the return challan.</p> : data.challans.map((ch) => (
            <div key={ch.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={ch.docType === "RDC" ? "attention" : "success"}>{ch.docType === "RDC" ? "Delivery" : "Return"}</Badge>
                <DocNo className="font-semibold">{ch.docNo}</DocNo><span className="font-mono text-xs text-muted">{formatDate(ch.docDate)}</span>
                <span className="text-xs text-muted">{[ch.vehicleNo, ch.transporter, ch.lrNo && `LR ${ch.lrNo}`].filter(Boolean).join(" · ")}</span>
                <a href={`/api/rent/challans/${ch.id}/pdf`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-info hover:underline"><FileDown className="size-3" /> PDF</a>
              </div>
              <ul className="mt-1 text-xs text-muted">{ch.lines.map((l) => <li key={l.id}>{l.machineLabel}{l.hourMeter ? ` · ${l.hourMeter} h` : ""} · <span className={cn(l.condition !== "OK" && "font-medium text-danger")}>{l.condition === "OK" ? "OK" : l.condition === "DAMAGED" ? "Damaged" : "Parts missing"}</span>{l.remarks ? ` — ${l.remarks}` : ""}</li>)}</ul>
            </div>
          ))}
        </TabsContent>

        <TabsContent value="invoices" className="pt-4">
          {data.invoices.length === 0 ? <p className="text-sm text-muted">No invoices yet. Rent is billed monthly in arrears by the rental invoicing run (1st of each month), or on demand.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {data.invoices.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <Link href={`/money/invoices/${i.id}`} className="font-mono text-xs text-info hover:underline">{i.docNo}</Link>
                  <span className="font-mono text-xs text-muted">{i.periodFrom ? `${formatDate(i.periodFrom)} → ${formatDate(i.periodTo)}` : formatDate(i.docDate)}</span>
                  <StatusPill status={statusLabel("TI", i.status)} className="ml-auto" />
                  <Amount value={i.total} className="w-28 text-right" />
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="deposit" className="space-y-4 pt-4">
          <DL cols={2} items={[
            ["Security deposit", formatINR(c.depositAmount, 0)],
            ["Received", `${formatINR(c.depositReceived, 0)}${c.depositReceivedOn ? ` on ${formatDate(c.depositReceivedOn)}` : ""}${c.depositRef ? ` · ${c.depositRef}` : ""}`],
            ["Damage deducted", formatINR(c.damageDeducted, 0)],
            ["Refunded", `${formatINR(c.depositRefunded, 0)}${c.depositRefundedOn ? ` on ${formatDate(c.depositRefundedOn)}` : ""}`],
            ["Held now", <b key="h" className="font-mono">{formatINR(c.depositHeld, 0)}</b>],
          ]} />
          <div>
            <SectionTitle>Damage</SectionTitle>
            {data.damages.length === 0 ? <p className="text-sm text-muted">No damage recorded on return.</p> : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {data.damages.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                    <DocNo className="font-semibold">{d.machineCode}</DocNo><span className="min-w-0 flex-1">{d.description}</span>
                    <span className="font-mono text-xs text-muted">est. {formatINR(d.repairEstimate, 0)}</span>
                    <Amount value={d.chargeAmount} />
                    <StatusPill status={{ ASSESSED: "Assessed", BILLED: "Billed", DEDUCTED: "Deducted", WAIVED: "Waived" }[d.status] ?? d.status} />
                    {d.status === "ASSESSED" && p.approve && <Button size="sm" variant="ghost" onClick={() => run(() => contractAction(c.id, { op: "waiveDamage", damageId: d.id }), { success: "Damage waived" })}>Waive</Button>}
                  </li>
                ))}
              </ul>
            )}
            {openDamages.length > 0 && <p className="mt-1 text-xs text-muted">Open damage is added to the next rental invoice automatically, or deduct it from the deposit.</p>}
          </div>
        </TabsContent>

        {data.amendments.length > 0 && (
          <TabsContent value="amend" className="pt-4">
            <ul className="divide-y divide-border rounded-lg border border-border">
              {data.amendments.map((a) => (
                <li key={a.id} className="px-3 py-2 text-sm"><span className="font-mono text-xs">#{a.seq}</span> {a.kind === "EXTENSION" ? "Extended" : "Ended early"}: <span className="font-mono text-xs">{formatDate(a.oldEndDate)} → {formatDate(a.newEndDate)}</span><p className="text-xs text-muted">{a.reason} · {a.byName ?? "System"}</p></li>
              ))}
            </ul>
          </TabsContent>
        )}

        {data.pnl && (
          <TabsContent value="pnl" className="space-y-3 pt-4">
            <p className="text-xs text-muted">Posted invoices less direct costs. Visible only to roles that see margins.</p>
            <div className="rounded-lg border border-border">
              {[["Rent invoiced (taxable)", data.pnl.revenue], ["Damage deducted from deposit", data.pnl.deducted], ["Transport cost", `-${data.pnl.transportCost}`], ["Maintenance & repair cost", `-${data.pnl.maintenanceCost}`]].map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-border px-3 py-2 text-sm"><span className="text-muted">{k}</span><Amount value={v!} /></div>
              ))}
              <div className="flex justify-between px-3 py-2 text-sm font-semibold"><span>Contract margin{data.pnl.marginPct ? ` (${data.pnl.marginPct}%)` : ""}</span><Amount value={data.pnl.margin} className={cn(Number(data.pnl.margin) < 0 && "text-danger")} /></div>
            </div>
          </TabsContent>
        )}

        <TabsContent value="activity" className="space-y-4 pt-4">
          <SectionTitle>Attachments</SectionTitle>
          <Attachments entity="RentalContract" entityId={c.id} items={data.attachments} canEdit={p.edit} />
          <SectionTitle>History</SectionTitle>
          <HistoryList logs={data.logs} />
        </TabsContent>
      </Tabs>

      {open === "dispatch" && <DispatchDialog open onOpenChange={() => setOpen(null)} data={data} />}
      {open === "return" && <ReturnDialog open onOpenChange={() => setOpen(null)} data={data} />}
      {open === "extend" && <ExtendContractDialog open onOpenChange={() => setOpen(null)} data={data} />}
      {open === "cancel" && <CancelContractDialog open onOpenChange={() => setOpen(null)} data={data} />}
      {(open === "RECEIVE" || open === "REFUND" || open === "DEDUCT") && <DepositDialog open onOpenChange={() => setOpen(null)} data={data} mode={open} />}
    </div>
  );
}
