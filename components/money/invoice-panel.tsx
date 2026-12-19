"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Package, Pencil, Plus, QrCode, RefreshCw, Trash2, Truck, Wrench, XCircle } from "lucide-react";
import Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox, Dialog, DialogContent } from "@/components/ui/overlay";
import { DL, SectionTitle } from "@/components/records/record-extras";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { cancelEwbAction, createCreditNoteAction, generateEwbAction, generateIrnAction, recordCommissioningAction, updateDispatchAction } from "@/server/actions/money";
import type { loadDocView } from "@/server/queries/sales-docs";

type ViewData = NonNullable<Awaited<ReturnType<typeof loadDocView>>>;
export type InvoiceMoney = NonNullable<ViewData["money"]>;
export type InvoiceDialog = "transport" | "packages" | "commission" | "ewbCancel" | "creditNote" | null;

const EINV_LABEL: Record<string, string> = { NOT_REQUIRED: "Not required", PENDING: "Pending", GENERATED: "Generated", FAILED: "Failed", CANCELLED: "Cancelled" };
const MODES = ["Road", "Rail", "Air", "Ship"];
const today = () => new Date().toISOString().slice(0, 10);

export function useInvoiceActions() {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const act = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) { toast.error(r.error); return false; }
    toast.success(msg);
    router.refresh();
    return true;
  };
  return { busy, act };
}

/** Dispatch & e-invoice tab of a posted tax invoice. */
export function InvoiceDispatchTab({ docId, kind, status, money: m, onOpen, act }: { docId: string; kind: string; status: string; money: InvoiceMoney; onOpen: (d: InvoiceDialog) => void; act: ReturnType<typeof useInvoiceActions>["act"] }) {
  const posted = ["APPROVED", "SENT"].includes(status);
  const canEdit = m.perms.dispatch && status !== "CANCELLED";
  const ewbLive = m.ewb.status === "GENERATED";
  const t = m.transport;
  return (
    <div className="grid gap-4 @3xl:grid-cols-2">
      <section className="rounded-lg border border-border bg-surface p-4">
        <SectionTitle action={canEdit && !ewbLive && <Button size="sm" variant="ghost" onClick={() => onOpen("transport")}><Pencil /> Edit</Button>}>Transport</SectionTitle>
        <DL items={[
          ["Dispatch from", m.locationName ?? "—"], ["Mode", t.transportMode || "—"],
          ["Transporter", t.transporterName || "—"], ["Transporter ID", t.transporterGstin ? <span className="font-mono">{t.transporterGstin}</span> : "—"],
          ["Vehicle no.", t.vehicleNo ? <span className="font-mono">{t.vehicleNo}</span> : "—"], ["LR no. / date", t.lrNo ? `${t.lrNo}${t.lrDate ? ` · ${formatDate(t.lrDate)}` : ""}` : "—"],
          ["Distance", t.distanceKm != null ? `${t.distanceKm} km` : "—"], ["Dispatched", m.dispatchedAt ? formatDateTime(m.dispatchedAt) : "—"],
        ]} />
        {ewbLive && <p className="mt-3 text-xs text-muted">Transport is locked while the e-way bill is live. Cancel the e-way bill to change it.</p>}
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <SectionTitle action={<div className="flex gap-1">
          {canEdit && <Button size="sm" variant="ghost" onClick={() => onOpen("packages")}><Package /> Packages</Button>}
          <Button size="sm" variant="ghost" asChild><a href={`/api/docs/${docId}/dispatch`} target="_blank" rel="noreferrer"><FileText /> Packing list</a></Button>
          <Button size="sm" variant="ghost" asChild><a href={`/api/docs/${docId}/dispatch?kind=challan`} target="_blank" rel="noreferrer"><FileText /> Challan</a></Button>
        </div>}>Packing list</SectionTitle>
        {m.packages.length === 0 ? <p className="text-sm text-muted">No packages entered yet.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted"><th className="py-1 font-medium">Pkg</th><th className="font-medium">Contents</th><th className="font-medium">Dimensions</th><th className="text-right font-medium">Gross kg</th></tr></thead>
            <tbody>{m.packages.map((p) => <tr key={p.no} className="border-t border-border"><td className="py-1.5 font-mono">{p.no}</td><td>{p.description}</td><td className="text-muted">{p.dimensions || "—"}</td><td className="text-right font-mono">{p.grossKg || "—"}</td></tr>)}</tbody>
          </table>
        )}
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <SectionTitle action={posted && canEdit && (m.einvoice.status === "PENDING" || m.einvoice.status === "FAILED") && <Button size="sm" variant="primary" onClick={() => void act("irn", () => generateIrnAction(docId), "IRN generated")}><RefreshCw /> {m.einvoice.status === "FAILED" ? "Retry IRN" : "Generate IRN"}</Button>}>e-Invoice (IRN)</SectionTitle>
        <div className="flex gap-4">
          {m.einvoice.irn && <a href={`/api/docs/${docId}/pdf`} target="_blank" rel="noreferrer" className="grid size-20 shrink-0 place-items-center rounded-md border border-border bg-surface-2 text-muted" title="The signed QR prints on the invoice PDF"><QrCode className="size-10" /></a>}
          <div className="min-w-0 flex-1 space-y-2 text-sm">
            <div className="flex items-center gap-2"><span className="text-xs text-muted">Status</span><StatusPill status={EINV_LABEL[m.einvoice.status ?? ""] ?? (posted ? "Not required" : "Pending")} /></div>
            {m.einvoice.irn && <p className="break-all font-mono text-xs">{m.einvoice.irn}</p>}
            {m.einvoice.ackNo && <p className="text-xs text-muted">Ack {m.einvoice.ackNo} · {m.einvoice.ackDate && formatDateTime(m.einvoice.ackDate)}</p>}
            {m.einvoice.error && <p className="rounded-md bg-danger-soft px-2 py-1 text-xs text-danger">{m.einvoice.error}</p>}
            {m.einvoice.status === "GENERATED" && <p className="text-xs text-muted">{m.einvoice.cancellable ? `Can be cancelled with the invoice within ${m.einvoice.windowHours} hours of acknowledgement.` : `Past the ${m.einvoice.windowHours}-hour window — corrections need a credit note.`}</p>}
            {!posted && <p className="text-xs text-muted">The IRN is requested from the GST portal when the invoice is posted.</p>}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <SectionTitle action={<div className="flex gap-1">
          {posted && canEdit && !ewbLive && <Button size="sm" variant="primary" onClick={() => void act("ewb", () => generateEwbAction(docId), "E-way bill generated")}><Truck /> Generate e-way bill</Button>}
          {canEdit && m.ewb.cancellable && <Button size="sm" variant="ghost" className="text-danger" onClick={() => onOpen("ewbCancel")}><XCircle /> Cancel</Button>}
        </div>}>E-way bill</SectionTitle>
        <DL items={[
          ["Status", m.ewb.status ? <StatusPill status={m.ewb.status === "GENERATED" ? "Generated" : "Cancelled"} /> : "Not generated"],
          ["EWB no.", m.ewb.no ? <span className="font-mono">{m.ewb.no}</span> : "—"],
          ["Generated", m.ewb.date ? formatDateTime(m.ewb.date) : "—"], ["Valid until", m.ewb.validUntil ? formatDateTime(m.ewb.validUntil) : "—"],
        ]} />
        {!ewbLive && posted && <p className="mt-3 text-xs text-muted">Needs the IRN, the distance and a vehicle number or transporter ID.</p>}
      </section>

      {kind === "MACHINE" && (
        <section className="rounded-lg border border-border bg-surface p-4 @3xl:col-span-2">
          <SectionTitle action={posted && canEdit && <Button size="sm" variant={m.commissioning ? "ghost" : "primary"} onClick={() => onOpen("commission")}><Wrench /> {m.commissioning ? "Edit" : "Record commissioning"}</Button>}>Commissioning</SectionTitle>
          {m.commissioning ? <DL cols={3} items={[["Commissioned on", formatDate(m.commissioning.on)], ["By", m.commissioning.by], ["Notes", m.commissioning.notes || "—"]]} />
            : <p className="text-sm text-muted">Not commissioned yet. Accounts is reminded to collect the balance once it is recorded.</p>}
        </section>
      )}
    </div>
  );
}

/** Collection tab: balance, receipts and credit notes against the invoice. */
export function InvoiceCollectionTab({ docId, customerId, grandTotal, money: m, onCreditNote }: { docId: string; customerId: string; grandTotal: string; money: InvoiceMoney; onCreditNote: () => void }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 @2xl:grid-cols-4">
        <Stat label="Invoice total" value={formatINR(grandTotal)} />
        <Stat label="Received / credited" value={formatINR(m.paidAmount)} />
        <Stat label="Balance" value={formatINR(m.balance)} tone={Number(m.balance) > 0 ? (m.overdueDays > 0 ? "danger" : "warning") : "success"} />
        <Stat label="Due date" value={m.dueDate ? formatDate(m.dueDate) : "—"} note={m.overdueDays > 0 ? `${m.overdueDays} days overdue` : undefined} />
      </div>
      <div className="flex flex-wrap gap-2">
        {m.perms.receipt && Number(m.balance) > 0 && <Button variant="primary" asChild><Link href={`/money/receipts?new=1&customer=${customerId}&invoice=${docId}`}><Plus /> Record receipt</Link></Button>}
        {m.perms.creditNote && <Button variant="outline" onClick={onCreditNote}><FileText /> Raise credit note</Button>}
      </div>
      <section>
        <SectionTitle>Receipts</SectionTitle>
        {m.receipts.length === 0 ? <p className="text-sm text-muted">No receipts allocated.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {m.receipts.map((r) => <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm"><Link href={`/money/receipts?id=${r.id}`} className="font-mono text-info hover:underline">{r.docNo}</Link><span className="text-muted">{formatDate(r.date)} · {r.mode}</span>{r.status === "CANCELLED" && <StatusPill status="Cancelled" />}<span className="ml-auto font-mono">{formatINR(r.amount)}</span></li>)}
          </ul>
        )}
      </section>
      <section>
        <SectionTitle>Credit notes</SectionTitle>
        {m.creditNotes.length === 0 ? <p className="text-sm text-muted">None.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {m.creditNotes.map((c) => <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm"><Link href={`/money/credit-notes/${c.id}`} className="font-mono text-info hover:underline">{c.docNo}</Link><span className="truncate text-muted">{formatDate(c.date)} · {c.reason}</span>{c.status === "CANCELLED" && <StatusPill status="Cancelled" />}<span className="ml-auto font-mono">{formatINR(c.amount)}</span></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "danger" | "warning" | "success" }) {
  const c = tone === "danger" ? "text-danger" : tone === "warning" ? "text-accent-text" : tone === "success" ? "text-success" : "";
  return <div className="rounded-lg border border-border bg-surface p-3"><p className="text-xs text-muted">{label}</p><p className={`font-mono text-lg font-semibold ${c}`}>{value}</p>{note && <p className="text-xs text-danger">{note}</p>}</div>;
}

/** All invoice dialogs in one place; the DocView controls which is open. */
export function InvoiceDialogs({ open, onClose, docId, docDate, status, money: m, lines, act }: {
  open: InvoiceDialog; onClose: () => void; docId: string; docDate: string; status: string; money: InvoiceMoney;
  lines: ViewData["lines"]; act: ReturnType<typeof useInvoiceActions>["act"];
}) {
  return (
    <>
      <TransportDialog key={`tr-${open === "transport"}`} open={open === "transport"} onClose={onClose} docId={docId} status={status} m={m} act={act} />
      <PackagesDialog key={`pk-${open === "packages"}`} open={open === "packages"} onClose={onClose} docId={docId} m={m} lines={lines} act={act} />
      <CommissionDialog key={`cm-${open === "commission"}`} open={open === "commission"} onClose={onClose} docId={docId} docDate={docDate} m={m} act={act} />
      <ReasonDialog open={open === "ewbCancel"} onClose={onClose} title="Cancel e-way bill" description="Allowed within 24 hours of generation, before the goods move." confirm="Cancel e-way bill" onConfirm={(r) => act("ewbc", () => cancelEwbAction(docId, r), "E-way bill cancelled")} />
      <CreditNoteDialog key={`cn-${open === "creditNote"}`} open={open === "creditNote"} onClose={onClose} docId={docId} docDate={docDate} lines={lines} />
    </>
  );
}

function TransportDialog({ open, onClose, docId, status, m, act }: { open: boolean; onClose: () => void; docId: string; status: string; m: InvoiceMoney; act: ReturnType<typeof useInvoiceActions>["act"] }) {
  const [f, setF] = React.useState({ locationId: m.locationId ?? "", ...m.transport, distanceKm: m.transport.distanceKm != null ? String(m.transport.distanceKm) : "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const draft = status === "DRAFT" || status === "PENDING_APPROVAL";
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Transport details" description="Printed on the invoice, packing list and delivery challan, and sent with the e-way bill.">
        <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act("transport", () => updateDispatchAction(docId, { ...(draft ? { locationId: f.locationId || null } : {}), transportMode: f.transportMode, transporterName: f.transporterName, transporterGstin: f.transporterGstin, vehicleNo: f.vehicleNo, lrNo: f.lrNo, lrDate: f.lrDate || null, distanceKm: f.distanceKm ? Number(f.distanceKm) : null }), "Transport details saved");
          if (ok) onClose();
        }}>
          <Field label="Dispatch from" htmlFor="tr-loc" hint={draft ? "Stock is issued from here when posted" : "Fixed once posted"} className="col-span-2">
            <NativeSelect id="tr-loc" value={f.locationId} onChange={set("locationId")} disabled={!draft}><option value="">Default finished goods store</option>{m.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</NativeSelect>
          </Field>
          <Field label="Mode" htmlFor="tr-mode"><NativeSelect id="tr-mode" value={f.transportMode} onChange={set("transportMode")}><option value="">—</option>{MODES.map((x) => <option key={x}>{x}</option>)}</NativeSelect></Field>
          <Field label="Distance (km)" htmlFor="tr-km"><Input id="tr-km" inputMode="numeric" value={f.distanceKm} onChange={set("distanceKm")} /></Field>
          <Field label="Transporter" htmlFor="tr-name"><Input id="tr-name" value={f.transporterName} onChange={set("transporterName")} /></Field>
          <Field label="Transporter ID / GSTIN" htmlFor="tr-gst"><Input id="tr-gst" className="font-mono uppercase" maxLength={15} value={f.transporterGstin} onChange={set("transporterGstin")} /></Field>
          <Field label="Vehicle no." htmlFor="tr-veh"><Input id="tr-veh" className="font-mono uppercase" value={f.vehicleNo} onChange={set("vehicleNo")} placeholder="GJ06AB1234" /></Field>
          <Field label="LR no." htmlFor="tr-lr"><Input id="tr-lr" value={f.lrNo} onChange={set("lrNo")} /></Field>
          <Field label="LR date" htmlFor="tr-lrd"><Input id="tr-lrd" type="date" value={f.lrDate} onChange={set("lrDate")} /></Field>
          <div className="col-span-2 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit">Save</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PackagesDialog({ open, onClose, docId, m, lines, act }: { open: boolean; onClose: () => void; docId: string; m: InvoiceMoney; lines: ViewData["lines"]; act: ReturnType<typeof useInvoiceActions>["act"] }) {
  const blank = (d = "") => ({ description: d, dimensions: "", grossKg: "", netKg: "" });
  const [rows, setRows] = React.useState(m.packages.length ? m.packages.map((p) => ({ description: p.description, dimensions: p.dimensions, grossKg: p.grossKg, netKg: p.netKg })) : [blank(lines[0]?.description ?? "")]);
  const upd = (i: number, k: keyof ReturnType<typeof blank>, v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Packing list" description="One row per crate, skid or loose package." className="max-w-3xl">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act("packages", () => updateDispatchAction(docId, { packages: rows.map((r, i) => ({ no: i + 1, description: r.description, dimensions: r.dimensions || null, grossKg: r.grossKg || null, netKg: r.netKg || null })) }), "Packing list saved");
          if (ok) onClose();
        }}>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[2rem_1fr_9rem_5.5rem_5.5rem_2rem] items-center gap-2">
                <span className="font-mono text-sm text-muted">{i + 1}</span>
                <Input aria-label={`Package ${i + 1} contents`} value={r.description} onChange={(e) => upd(i, "description", e.target.value)} placeholder="Contents" />
                <Input aria-label={`Package ${i + 1} dimensions`} value={r.dimensions} onChange={(e) => upd(i, "dimensions", e.target.value)} placeholder="L×W×H cm" />
                <Input aria-label={`Package ${i + 1} gross kg`} inputMode="decimal" className="text-right font-mono" value={r.grossKg} onChange={(e) => upd(i, "grossKg", e.target.value)} placeholder="Gross" />
                <Input aria-label={`Package ${i + 1} net kg`} inputMode="decimal" className="text-right font-mono" value={r.netKg} onChange={(e) => upd(i, "netKg", e.target.value)} placeholder="Net" />
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove package" disabled={rows.length === 1} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setRows((r) => [...r, blank()])}><Plus /> Add package</Button>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit">Save packing list</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CommissionDialog({ open, onClose, docId, docDate, m, act }: { open: boolean; onClose: () => void; docId: string; docDate: string; m: InvoiceMoney; act: ReturnType<typeof useInvoiceActions>["act"] }) {
  const [f, setF] = React.useState({ date: m.commissioning?.on ?? today(), by: m.commissioning?.by ?? "", notes: m.commissioning?.notes ?? "" });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Record commissioning" description="Marks the machine as handed over at site. Accounts is told to collect the balance.">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await act("commission", () => recordCommissioningAction(docId, f), "Commissioning recorded")) onClose(); }}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" htmlFor="cm-d" required><Input id="cm-d" type="date" min={docDate} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label="Commissioned by" htmlFor="cm-by" required><Input id="cm-by" value={f.by} onChange={(e) => setF({ ...f, by: e.target.value })} placeholder="Engineer name" /></Field>
          </div>
          <Field label="Notes" htmlFor="cm-n"><Textarea id="cm-n" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Trial run results, customer sign-off…" /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!f.by.trim()}>Save</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreditNoteDialog({ open, onClose, docId, docDate, lines }: { open: boolean; onClose: () => void; docId: string; docDate: string; lines: ViewData["lines"] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [f, setF] = React.useState({ docDate: today(), reason: "", returnToStock: false });
  const [q, setQ] = React.useState<Record<string, { qty: string; rate: string }>>(Object.fromEntries(lines.map((l) => [l.id, { qty: "0", rate: l.rate }])));
  const total = lines.reduce((s, l) => {
    const x = q[l.id]!;
    const taxable = new Decimal(Number(x.qty) || 0).mul(Number(x.rate) || 0).mul(new Decimal(1).sub(new Decimal(l.discountPct).div(100)));
    return s.add(taxable.mul(new Decimal(1).add(new Decimal(l.taxRatePct).div(100))));
  }, new Decimal(0));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Raise credit note" description="Posts at once, reduces what the customer owes on this invoice and reverses the GST." className="max-w-3xl">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await createCreditNoteAction({ invoiceId: docId, docDate: f.docDate, reason: f.reason, returnToStock: f.returnToStock, lines: lines.map((l) => ({ lineId: l.id, qty: q[l.id]!.qty || "0", rate: q[l.id]!.rate })) });
          setBusy(false);
          if (!r.ok) return void toast.error(r.error);
          toast.success(`Credit note ${r.data!.docNo} posted`);
          onClose();
          router.push(`/money/credit-notes/${r.data!.id}`);
        }}>
          <div className="grid grid-cols-[10rem_1fr] gap-3">
            <Field label="Date" htmlFor="cn-d" required><Input id="cn-d" type="date" min={docDate} value={f.docDate} onChange={(e) => setF({ ...f, docDate: e.target.value })} /></Field>
            <Field label="Reason" htmlFor="cn-r" required><Input id="cn-r" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Goods returned, rate difference, short supply…" /></Field>
          </div>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted"><th className="py-1 font-medium">Line</th><th className="text-right font-medium">Invoiced</th><th className="w-24 text-right font-medium">Credit qty</th><th className="w-32 text-right font-medium">Rate</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-t border-border">
                  <td className="py-1.5 pr-2">{l.description}</td>
                  <td className="text-right font-mono text-muted">{l.qty} {l.uomCode}</td>
                  <td className="pl-2"><Input aria-label={`Credit quantity for ${l.description}`} inputMode="decimal" className="h-8 text-right font-mono" value={q[l.id]!.qty} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id]!, qty: e.target.value } })} /></td>
                  <td className="pl-2"><Input aria-label={`Credit rate for ${l.description}`} inputMode="decimal" className="h-8 text-right font-mono" value={q[l.id]!.rate} onChange={(e) => setQ({ ...q, [l.id]: { ...q[l.id]!, rate: e.target.value } })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.returnToStock} onCheckedChange={(v) => setF({ ...f, returnToStock: v === true })} /> Goods are coming back — take them into stock</label>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted">Credit incl. GST ≈ <span className="font-mono font-semibold text-fg">{formatINR(total.toFixed(2))}</span></span>
            <div className="flex gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || !f.reason.trim() || total.lte(0)}>Post credit note</Button></div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({ open, onClose, title, description, confirm, onConfirm }: { open: boolean; onClose: () => void; title: string; description: string; confirm: string; onConfirm: (r: string) => Promise<boolean> }) {
  const [text, setText] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description={description}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await onConfirm(text)) { setText(""); onClose(); } }}>
          <Field label="Reason" htmlFor="rs-r" required><Textarea id="rs-r" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={text.trim().length < 3}>{confirm}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
