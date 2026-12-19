"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Decimal from "decimal.js";
import { ArrowLeft, Link2, Loader2, Plus, Save, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Checkbox } from "@/components/ui/overlay";
import { purchaseDocSchema, type PurchaseDocInput, type PurchaseLineInput } from "@/lib/schemas/buy";
import { computeTotals } from "@/lib/tax";
import { COST_CENTRES, PURCHASE_LABEL, PURCHASE_ROUTE, TDS_SECTIONS, tdsFor, type PurchaseDocType } from "@/lib/purchase";
import { formatINR } from "@/lib/format";
import { savePurchaseDocAction, submitPurchaseDocAction } from "@/server/actions/buy";
import type { PurchaseEditorData } from "@/server/queries/buy";
import { cn } from "@/lib/utils";

const blank = (): PurchaseLineInput => ({ itemId: null, description: "", hsnSac: "", uomCode: "NOS", qty: "1", rate: "0", discountPct: "0", taxRatePct: "18", sourceLineId: null, acceptedQty: "", rejectedQty: "0", requiredBy: "", workOrderId: null });
const cell = "h-8 w-full rounded border border-transparent bg-transparent px-1.5 text-sm hover:border-border focus:border-ring focus:bg-surface focus:outline-none aria-[invalid=true]:border-danger";
const valid = (s: string | null | undefined) => { try { return new Decimal(s || 0); } catch { return new Decimal(0); } };

export function PurchaseEditor({ type, initial, data }: { type: PurchaseDocType; initial: (PurchaseDocInput & { status?: string; docNo?: string; sourceLabels?: Record<string, string> }) | null; data: PurchaseEditorData }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [v, setV] = React.useState<PurchaseDocInput>(() => initial ?? {
    docType: type, docDate: today, vendorId: null, requiredBy: "", locationId: type === "GRN" || type === "PO" ? (data.locations.find((l) => l.kind === "STORE")?.id ?? null) : null,
    paymentTerms: "", deliveryTerms: "", rfqVendorIds: [], vendorInvoiceNo: "", vendorInvoiceDate: today, challanNo: "", vehicleNo: "", tdsSection: "", costCentre: type === "BILL" || type === "PO" ? "MFG" : "", notes: "", source: "MANUAL", workOrderId: null,
    lines: [blank()],
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState<"save" | "submit" | null>(null);
  const set = <K extends keyof PurchaseDocInput>(k: K, val: PurchaseDocInput[K]) => setV((s) => ({ ...s, [k]: val }));
  const setLine = (i: number, patch: Partial<PurchaseLineInput>) => setV((s) => ({ ...s, lines: s.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const vendor = data.vendors.find((x) => x.id === v.vendorId);
  const priced = (type === "PO" || type === "GRN" || type === "BILL") && !data.hideRate;
  const hasVendor = type === "PO" || type === "GRN" || type === "BILL";
  const fromSource = v.lines.some((l) => l.sourceLineId);
  const isNew = !initial?.id;

  const totals = React.useMemo(() => {
    try {
      return computeTotals(v.lines.map((l) => ({ qty: valid(l.qty).toString(), rate: valid(l.rate).toString(), discountPct: valid(l.discountPct).toString(), taxRatePct: valid(l.taxRatePct).toString() })), { supplierStateCode: vendor?.stateCode ?? data.companyStateCode, placeOfSupply: data.companyStateCode });
    } catch { return null; }
  }, [v.lines, vendor, data.companyStateCode]);
  const tds = type === "BILL" && totals ? tdsFor(v.tdsSection || vendor?.tdsSection, totals.taxableTotal, { pan: vendor?.pan }) : null;

  const pickItem = (i: number, id: string) => {
    const it = data.items.find((x) => x.id === id);
    if (!it) return;
    setLine(i, { itemId: it.id, description: it.name, hsnSac: it.hsnSac, uomCode: it.uomCode, taxRatePct: String(Number(it.ratePct)), ...(priced && it.lastRate && valid(v.lines[i]!.rate).eq(0) ? { rate: it.lastRate } : {}) });
  };

  const save = async (andSubmit: boolean) => {
    const payload: PurchaseDocInput = { ...v, lines: v.lines.map((l) => ({ ...l, acceptedQty: type === "GRN" ? valid(l.qty).sub(valid(l.rejectedQty)).toString() : null, rejectedQty: type === "GRN" ? (l.rejectedQty || "0") : null })) };
    const parsed = purchaseDocSchema.safeParse(payload);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[i.path.join(".")] = i.message;
      setErrors(fe);
      return void toast.error("Please fix the highlighted fields.");
    }
    setErrors({});
    setBusy(andSubmit ? "submit" : "save");
    const r = await savePurchaseDocAction(payload);
    if (!r.ok) { setBusy(null); setErrors(r.fieldErrors ?? {}); return void toast.error(r.error); }
    if (andSubmit) {
      const s = await submitPurchaseDocAction(r.data!.id);
      setBusy(null);
      if (!s.ok) { toast.error(s.error); router.push(`${PURCHASE_ROUTE[type]}/${r.data!.id}`); return; }
      toast.success(s.data!.status === "PENDING_APPROVAL" ? "Submitted — waiting for approval" : type === "GRN" ? "GRN posted — stock updated" : type === "RFQ" ? "RFQ sent" : "Submitted");
    } else { setBusy(null); toast.success("Draft saved"); }
    router.push(`${PURCHASE_ROUTE[type]}/${r.data!.id}`);
    router.refresh();
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void save(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const err = (k: string) => errors[k];
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon-sm" aria-label="Back" asChild><Link href={initial?.id ? `${PURCHASE_ROUTE[type]}/${initial.id}` : PURCHASE_ROUTE[type]}><ArrowLeft /></Link></Button>
        <h1 className="text-lg font-semibold">{isNew ? `New ${PURCHASE_LABEL[type].toLowerCase()}` : <>Edit <span className="font-mono">{initial?.docNo}</span></>}</h1>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" disabled={!!busy} onClick={() => void save(false)}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save draft</Button>
          <Button variant="primary" disabled={!!busy} onClick={() => void save(true)}>{busy === "submit" ? <Loader2 className="animate-spin" /> : <Send />} {type === "GRN" ? "Save & post" : type === "RFQ" ? "Save & send" : "Save & submit"}</Button>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-surface p-4 md:grid-cols-3">
        {hasVendor && (
          <Field label="Vendor" required error={err("vendorId")} fetchedFrom={fromSource && v.vendorId ? "source document" : undefined} className="md:col-span-2">
            <Combobox aria-label="Vendor" value={v.vendorId} invalid={!!err("vendorId")} onChange={(id) => { set("vendorId", id); const vd = data.vendors.find((x) => x.id === id); if (type === "BILL" && vd?.tdsSection && !v.tdsSection) set("tdsSection", vd.tdsSection); }} options={data.vendors.map((x) => ({ value: x.id, label: x.name, hint: [x.code, x.city, x.gstin].filter(Boolean).join(" · "), keywords: [x.itemsSupplied] }))} placeholder="Pick a vendor" />
          </Field>
        )}
        <Field label="Date" htmlFor="pe-date" required error={err("docDate")}><Input id="pe-date" type="date" value={v.docDate} onChange={(e) => set("docDate", e.target.value)} /></Field>
        {(type === "IND" || type === "RFQ" || type === "PO") && <Field label="Needed by" htmlFor="pe-req"><Input id="pe-req" type="date" value={v.requiredBy ?? ""} onChange={(e) => set("requiredBy", e.target.value)} /></Field>}
        {(type === "PO" || type === "GRN") && (
          <Field label={type === "GRN" ? "Received into" : "Deliver to"} htmlFor="pe-loc" required={type === "GRN"} error={err("locationId")}>
            <NativeSelect id="pe-loc" value={v.locationId ?? ""} onChange={(e) => set("locationId", e.target.value || null)}><option value="">—</option>{data.locations.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</NativeSelect>
          </Field>
        )}
        {type === "IND" && (
          <Field label="For work order" htmlFor="pe-wo">
            <NativeSelect id="pe-wo" value={v.workOrderId ?? ""} onChange={(e) => set("workOrderId", e.target.value || null)}><option value="">Stores (general)</option>{data.workOrders.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</NativeSelect>
          </Field>
        )}
        {type === "GRN" && <>
          <Field label="Vendor challan / DC no." htmlFor="pe-ch"><Input id="pe-ch" value={v.challanNo ?? ""} onChange={(e) => set("challanNo", e.target.value)} /></Field>
          <Field label="Vehicle no." htmlFor="pe-veh"><Input id="pe-veh" value={v.vehicleNo ?? ""} onChange={(e) => set("vehicleNo", e.target.value.toUpperCase())} placeholder="GJ06AB1234" /></Field>
        </>}
        {type === "BILL" && <>
          <Field label="Vendor invoice no." htmlFor="pe-inv" required error={err("vendorInvoiceNo")}><Input id="pe-inv" value={v.vendorInvoiceNo ?? ""} aria-invalid={!!err("vendorInvoiceNo")} onChange={(e) => set("vendorInvoiceNo", e.target.value)} onFocus={(e) => e.target.value === "TBD" && set("vendorInvoiceNo", "")} /></Field>
          <Field label="Vendor invoice date" htmlFor="pe-invd"><Input id="pe-invd" type="date" value={v.vendorInvoiceDate ?? ""} onChange={(e) => set("vendorInvoiceDate", e.target.value)} /></Field>
          <Field label="TDS section" htmlFor="pe-tds" fetchedFrom={vendor?.tdsSection && v.tdsSection === vendor.tdsSection ? "vendor" : undefined}>
            <NativeSelect id="pe-tds" value={v.tdsSection ?? ""} onChange={(e) => set("tdsSection", e.target.value)}><option value="">No TDS</option>{Object.entries(TDS_SECTIONS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}</NativeSelect>
          </Field>
        </>}
        {(type === "PO" || type === "BILL") && (
          <Field label="Cost centre" htmlFor="pe-cc"><NativeSelect id="pe-cc" value={v.costCentre ?? ""} onChange={(e) => set("costCentre", e.target.value)}><option value="">—</option>{Object.entries(COST_CENTRES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
        )}
        {type === "RFQ" && (
          <Field label="Vendors to ask" required error={err("rfqVendorIds")} className="md:col-span-3">
            <div className="grid max-h-44 grid-cols-1 gap-1 overflow-y-auto rounded-md border border-border p-2 sm:grid-cols-2">
              {data.vendors.map((x) => (
                <label key={x.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={v.rfqVendorIds?.includes(x.id)} onCheckedChange={(c) => set("rfqVendorIds", c ? [...(v.rfqVendorIds ?? []), x.id] : (v.rfqVendorIds ?? []).filter((y) => y !== x.id))} aria-label={x.name} />
                  <span>{x.name}</span><span className="truncate text-xs text-muted">{x.itemsSupplied}</span>
                </label>
              ))}
            </div>
          </Field>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Lines</h2>{vendor && priced && <span className="text-xs text-muted">{vendor.stateCode === data.companyStateCode ? "CGST + SGST (same state)" : "IGST (other state)"}</span>}</div>
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b border-border text-left text-xs text-muted">
              <tr>
                <th className="w-8 px-2 py-2">#</th><th className="w-56 px-2 py-2">Item</th><th className="px-2 py-2">Description</th><th className="w-24 px-2 py-2">HSN</th>
                <th className="w-24 px-2 py-2 text-right">{type === "GRN" ? "Received" : "Qty"}</th>
                {type === "GRN" && <><th className="w-24 px-2 py-2 text-right">Rejected</th><th className="w-20 px-2 py-2 text-right">Accepted</th></>}
                {priced && <><th className="w-28 px-2 py-2 text-right">Rate</th><th className="w-16 px-2 py-2 text-right">Disc %</th></>}
                <th className="w-16 px-2 py-2 text-right">GST %</th>
                {(type === "IND" || type === "RFQ") && <th className="w-36 px-2 py-2">Needed by</th>}
                {priced && <th className="w-28 px-2 py-2 text-right">Taxable</th>}
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {v.lines.map((l, i) => (
                <tr key={i} className="border-b border-border align-top last:border-0">
                  <td className="px-2 py-1.5 font-mono text-xs text-subtle">{i + 1}</td>
                  <td className="px-2 py-1">
                    <Combobox aria-label={`Item for line ${i + 1}`} value={l.itemId} onChange={(id) => pickItem(i, id)} disabled={!!l.sourceLineId} options={data.items.map((x) => ({ value: x.id, label: `${x.code} · ${x.name}`, hint: x.type }))} placeholder="Item (optional)" className="h-8" />
                    {l.sourceLineId && <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted"><Link2 className="size-3" /> {initial?.sourceLabels?.[l.sourceLineId] ?? "from source"}</span>}
                  </td>
                  <td className="px-2 py-1"><input aria-label={`Description line ${i + 1}`} aria-invalid={!!err(`lines.${i}.description`)} className={cell} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></td>
                  <td className="px-2 py-1"><input aria-label={`HSN line ${i + 1}`} aria-invalid={!!err(`lines.${i}.hsnSac`)} className={cn(cell, "font-mono")} value={l.hsnSac} onChange={(e) => setLine(i, { hsnSac: e.target.value })} /></td>
                  <td className="px-2 py-1"><div className="flex items-center gap-1"><input aria-label={`Quantity line ${i + 1}`} aria-invalid={!!err(`lines.${i}.qty`)} className={cn(cell, "text-right font-mono")} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /><span className="text-xs text-muted">{l.uomCode}</span></div></td>
                  {type === "GRN" && <>
                    <td className="px-2 py-1"><input aria-label={`Rejected at gate line ${i + 1}`} className={cn(cell, "text-right font-mono")} value={l.rejectedQty ?? ""} onChange={(e) => setLine(i, { rejectedQty: e.target.value })} /></td>
                    <td className="px-2 py-1.5 text-right font-mono text-sm">{valid(l.qty).sub(valid(l.rejectedQty)).toString()}</td>
                  </>}
                  {priced && <>
                    <td className="px-2 py-1"><input aria-label={`Rate line ${i + 1}`} aria-invalid={!!err(`lines.${i}.rate`)} className={cn(cell, "text-right font-mono")} value={l.rate ?? ""} onChange={(e) => setLine(i, { rate: e.target.value })} /></td>
                    <td className="px-2 py-1"><input aria-label={`Discount line ${i + 1}`} className={cn(cell, "text-right font-mono")} value={l.discountPct ?? ""} onChange={(e) => setLine(i, { discountPct: e.target.value })} /></td>
                  </>}
                  <td className="px-2 py-1"><input aria-label={`GST line ${i + 1}`} className={cn(cell, "text-right font-mono")} value={l.taxRatePct ?? ""} onChange={(e) => setLine(i, { taxRatePct: e.target.value })} /></td>
                  {(type === "IND" || type === "RFQ") && <td className="px-2 py-1"><input type="date" aria-label={`Needed by line ${i + 1}`} className={cell} value={l.requiredBy ?? ""} onChange={(e) => setLine(i, { requiredBy: e.target.value })} /></td>}
                  {priced && <td className="px-2 py-1.5 text-right font-mono text-sm">{totals ? formatINR(totals.lines[i]?.taxable ?? "0") : "—"}</td>}
                  <td className="px-1 py-1">{v.lines.length > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} onClick={() => setV((s) => ({ ...s, lines: s.lines.filter((_, j) => j !== i) }))}><Trash2 /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {Object.entries(errors).filter(([k]) => k.startsWith("lines")).slice(0, 3).map(([k, m]) => <p key={k} role="alert" className="text-xs text-danger">Line {Number(k.split(".")[1]) + 1}: {m}</p>)}
        <Button variant="ghost" size="sm" onClick={() => setV((s) => ({ ...s, lines: [...s.lines, blank()] }))}><Plus /> Add line</Button>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="space-y-3 md:col-span-2">
          {type === "PO" && <>
            <Field label="Payment terms" htmlFor="pe-pt"><Textarea id="pe-pt" rows={2} value={v.paymentTerms ?? ""} onChange={(e) => set("paymentTerms", e.target.value)} placeholder={vendor ? `${vendor.paymentTermsDays} days from invoice` : ""} /></Field>
            <Field label="Delivery terms" htmlFor="pe-dt"><Textarea id="pe-dt" rows={2} value={v.deliveryTerms ?? ""} onChange={(e) => set("deliveryTerms", e.target.value)} placeholder="Ex-works / door delivery, packing, freight" /></Field>
          </>}
          <Field label="Notes" htmlFor="pe-notes"><Textarea id="pe-notes" rows={2} value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value)} /></Field>
        </div>
        {priced && totals && (
          <div className="h-fit rounded-lg border border-border bg-surface p-4 text-sm">
            <dl className="space-y-1.5">
              <div className="flex justify-between"><dt className="text-muted">Taxable value</dt><dd className="font-mono">{formatINR(totals.taxableTotal)}</dd></div>
              {totals.isInterState ? <div className="flex justify-between"><dt className="text-muted">IGST</dt><dd className="font-mono">{formatINR(totals.igstTotal)}</dd></div> : <><div className="flex justify-between"><dt className="text-muted">CGST</dt><dd className="font-mono">{formatINR(totals.cgstTotal)}</dd></div><div className="flex justify-between"><dt className="text-muted">SGST</dt><dd className="font-mono">{formatINR(totals.sgstTotal)}</dd></div></>}
              <div className="flex justify-between border-t border-border pt-2 font-semibold"><dt>Grand total</dt><dd className="font-mono">{formatINR(totals.grandTotal)}</dd></div>
              {tds && Number(tds.amount) > 0 && <>
                <div className="flex justify-between"><dt className="text-muted">TDS @ {tds.ratePct}%{!vendor?.pan && " (no PAN)"}</dt><dd className="font-mono">-{formatINR(tds.amount)}</dd></div>
                <div className="flex justify-between font-semibold"><dt>Net payable</dt><dd className="font-mono">{formatINR(new Decimal(totals.grandTotal).sub(tds.amount).toFixed(2))}</dd></div>
              </>}
            </dl>
            {type === "BILL" && fromSource && <p className="mt-2 text-xs text-muted">On submit the bill is matched against the PO rate and the quantity accepted at the GRN.</p>}
          </div>
        )}
      </section>
    </div>
  );
}
