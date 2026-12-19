"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Copy, Link2, Loader2, Plus, Save, Send, Settings2, Trash2 } from "lucide-react";
import Decimal from "decimal.js";
import { keepsApprovedPrice } from "@/lib/approvals";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Amount } from "@/components/ui/amount";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/misc";
import { Switch } from "@/components/ui/overlay";
import { ConfiguratorDialog } from "./configurator-dialog";
import { salesDocSchema, type SalesDocInput, type DocLineInput } from "@/lib/schemas/sell";
import { computeTotals, placeOfSupply } from "@/lib/tax";
import { amountInWords } from "@/lib/amount-words";
import { GST_STATES } from "@/lib/gstin";
import { BUSINESS_CONFIG, DOC_LABEL, DOC_ROUTE, KIND_LABEL } from "@/lib/config";
import type { SalesDocType } from "@/lib/doc-status";
import { formatINR } from "@/lib/format";
import type { EditorCustomer, EditorItem } from "@/server/queries/sales-docs";
import { saveSalesDocAction, submitDocAction } from "@/server/actions/sales";
import { cn } from "@/lib/utils";

type Customer = EditorCustomer & { openSo: string };
type Terms = { id: string; name: string; kind: string; body: string; isDefault: boolean };
const blankLine = (): DocLineInput => ({ itemId: null, description: "", hsnSac: "", uomCode: "NOS", qty: "1", rate: "0", discountPct: "0", taxRatePct: "18", sourceLineId: null });
const TERM_FIELDS = [
  { name: "paymentTerms", label: "Payment terms", kind: "PAYMENT" },
  { name: "deliveryTerms", label: "Delivery terms", kind: "DELIVERY" },
  { name: "warrantyTerms", label: "Warranty", kind: "WARRANTY" },
  { name: "otherTerms", label: "Other terms", kind: "GENERAL" },
] as const;
const cellInput = "h-8 w-full rounded border border-transparent bg-transparent px-1.5 text-sm hover:border-border focus:border-ring focus:bg-surface focus:outline-none aria-[invalid=true]:border-danger";

export function DocEditor({ type, initial, data, leadId, leadLabel }: {
  type: SalesDocType;
  initial: (SalesDocInput & { status?: string; docNo?: string; sourceLabels?: Record<string, string>; sourcePrices?: Record<string, { rate: string; discountPct: string }> }) | null;
  data: { supplierStateCode: string; defaultPriceListId: string | null; customers: Customer[]; items: EditorItem[]; terms: Terms[] };
  leadId?: string | null; leadLabel?: string | null;
}) {
  const router = useRouter();
  const isNew = !initial?.id;
  const today = new Date().toISOString().slice(0, 10);
  const defaultTerm = (kind: string) => data.terms.find((t) => t.kind === kind && t.isDefault)?.body ?? "";
  const form = useForm<SalesDocInput>({
    resolver: zodResolver(salesDocSchema) as never,
    defaultValues: initial ?? {
      docType: type, kind: "MACHINE", docDate: today, customerId: "", billingAddressId: "", shippingAddressId: "", contactId: "", reverseCharge: false,
      validUntil: "", customerPoNo: "", customerPoDate: "", deliveryDate: "", subject: "",
      paymentTerms: defaultTerm("PAYMENT"), deliveryTerms: defaultTerm("DELIVERY"), warrantyTerms: defaultTerm("WARRANTY"), otherTerms: defaultTerm("GENERAL"),
      notes: "", internalNotes: "", lines: [blankLine()],
    },
  });
  const { register, control, setValue, getValues, handleSubmit, formState, setError } = form;
  const lines = useFieldArray({ control, name: "lines" });
  const w = useWatch({ control });
  const e = formState.errors;
  const [cfgOpen, setCfgOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<"save" | "submit" | null>(null);
  const linked = !!initial?.lines?.some((l) => l.sourceLineId);

  const customer = data.customers.find((c) => c.id === w.customerId);
  const billing = customer?.addresses.find((a) => a.id === w.billingAddressId);
  const shipping = customer?.addresses.find((a) => a.id === (w.shippingAddressId || w.billingAddressId));
  const priceListId = customer?.priceListId ?? data.defaultPriceListId;
  const itemById = React.useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);
  const priceFor = React.useCallback((it: EditorItem) => (priceListId && it.prices[priceListId]) || it.salePrice, [priceListId]);

  const pos = billing ? placeOfSupply({ kind: (w.kind ?? "MACHINE") as "MACHINE", billingStateCode: billing.stateCode, shippingStateCode: shipping?.stateCode, servicePosRule: BUSINESS_CONFIG.servicePosRule }) : data.supplierStateCode;
  const safe = (v: string | undefined, d = "0") => (v && /^-?\d*\.?\d+$/.test(v) ? v : d);
  const totals = computeTotals((w.lines ?? []).map((l) => ({ qty: safe(l?.qty), rate: safe(l?.rate), discountPct: safe(l?.discountPct), taxRatePct: safe(l?.taxRatePct) })), { supplierStateCode: data.supplierStateCode, placeOfSupply: pos, reverseCharge: !!w.reverseCharge });
  const exposure = customer ? new Decimal(customer.openingBalance).add(customer.openSo).add(type === "SO" ? totals.grandTotal : 0) : new Decimal(0);
  const overCredit = !!customer && Number(customer.creditLimit) > 0 && exposure.gt(customer.creditLimit);

  const pickCustomer = (id: string) => {
    const c = data.customers.find((x) => x.id === id);
    setValue("customerId", id, { shouldDirty: true, shouldValidate: true });
    if (!c) return;
    const bill = c.addresses.find((a) => a.isDefaultBilling && a.kind !== "SITE") ?? c.addresses.find((a) => a.kind !== "SITE");
    const ship = c.addresses.find((a) => a.isDefaultShipping) ?? bill;
    setValue("billingAddressId", bill?.id ?? "", { shouldValidate: true });
    setValue("shippingAddressId", ship?.id ?? "");
    setValue("contactId", c.contacts.find((p) => p.isPrimary)?.id ?? "");
    // re-price item lines from this customer's price list
    const pl = c.priceListId ?? data.defaultPriceListId;
    getValues("lines").forEach((l, i) => {
      const it = l.itemId ? itemById.get(l.itemId) : undefined;
      if (it && !l.sourceLineId) setValue(`lines.${i}.rate`, (pl && it.prices[pl]) || it.salePrice);
    });
  };

  const pickItem = (i: number, id: string) => {
    const it = itemById.get(id);
    if (!it) return;
    setValue(`lines.${i}.itemId`, id, { shouldDirty: true });
    setValue(`lines.${i}.description`, it.description ? `${it.name}\n${it.description}` : it.name, { shouldValidate: true });
    setValue(`lines.${i}.hsnSac`, it.hsnSac, { shouldValidate: true });
    setValue(`lines.${i}.uomCode`, it.uomCode);
    setValue(`lines.${i}.taxRatePct`, String(Number(it.ratePct)));
    setValue(`lines.${i}.rate`, priceFor(it), { shouldValidate: true });
    if (it.type === "SERVICE" && w.kind === "MACHINE" && getValues("lines").length === 1) setValue("kind", "SERVICE");
  };

  const gridKeys = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const row = Number((ev.target as HTMLElement).closest("[data-row]")?.getAttribute("data-row") ?? -1);
    if (ev.altKey && ev.key.toLowerCase() === "n") { ev.preventDefault(); lines.append(blankLine()); }
    else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "d" && row >= 0) { ev.preventDefault(); lines.insert(row + 1, { ...getValues(`lines.${row}`), sourceLineId: null }); }
    else if ((ev.ctrlKey || ev.metaKey) && ev.key === "Delete" && row >= 0 && lines.fields.length > 1) { ev.preventDefault(); lines.remove(row); }
  };

  const save = async (v: SalesDocInput, submit: boolean) => {
    setBusy(submit ? "submit" : "save");
    try {
      const r = await saveSalesDocAction({ ...v, id: initial?.id, docType: type, leadId: isNew ? leadId : undefined });
      if (!r.ok) {
        for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as never, { message: m });
        return void toast.error(r.error);
      }
      const id = r.data!.id;
      if (submit) {
        const s = await submitDocAction(id);
        if (!s.ok) { toast.error(s.error); router.push(`${DOC_ROUTE[type]}/${id}`); return; }
        toast.success(s.data!.status === "PENDING_APPROVAL" ? "Submitted — waiting for approval" : `${DOC_LABEL[type]} approved`);
      } else toast.success(isNew ? "Draft saved" : "Changes saved");
      router.push(`${DOC_ROUTE[type]}/${id}`);
      router.refresh();
    } finally {
      setBusy(null);
    }
  };
  const onSave = handleSubmit((v) => save(v, false), () => toast.error("Please fix the highlighted fields."));
  const onSubmit = handleSubmit((v) => save(v, true), () => toast.error("Please fix the highlighted fields."));

  const configItems = React.useMemo(() => data.items.filter((i) => i.isConfigurable || i.type === "OPTION").map((i) => ({ ...i, priceListRate: priceListId ? i.prices[priceListId] : null })), [data.items, priceListId]);
  const itemOptions = React.useMemo(() => data.items.map((i) => ({ value: i.id, label: i.name, hint: i.code, keywords: [i.hsnSac, i.type] })), [data.items]);
  const billingAddrs = customer?.addresses.filter((a) => a.kind !== "SITE") ?? [];

  return (
    <form onSubmit={(ev) => { ev.preventDefault(); void onSave(); }} onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); void onSave(); } if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") { ev.preventDefault(); void onSubmit(); } }} noValidate className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Back" onClick={() => router.back()}><ArrowLeft /></Button>
        <div>
          <h1 className="text-lg font-semibold tracking-tight">{isNew ? `New ${DOC_LABEL[type]?.toLowerCase()}` : `Edit ${initial?.docNo}`}</h1>
          <p className="text-sm text-muted">{isNew ? "Number is assigned when you save." : "Draft — changes are recorded in the history."}{leadLabel && <> · from lead <span className="font-mono">{leadLabel}</span></>}</p>
        </div>
        {linked && <Badge tone="info" className="ml-2"><Link2 className="size-3" /> Lines linked to source document</Badge>}
      </div>

      {overCredit && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <span><b>{customer!.name}</b> will be over the credit limit of {formatINR(customer!.creditLimit)} (exposure {formatINR(exposure.toFixed(2))}). {type === "SO" ? "The order will need the owner’s approval." : "Sales orders for this customer will need approval."}</span>
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-surface p-4 lg:grid-cols-4">
        <Field label="Customer" htmlFor="d-cust" required error={e.customerId?.message} className="lg:col-span-2">
          <Combobox id="d-cust" aria-label="Customer" value={w.customerId} onChange={pickCustomer} invalid={!!e.customerId} disabled={linked}
            options={data.customers.map((c) => ({ value: c.id, label: c.name, hint: c.code, keywords: c.addresses.map((a) => `${a.gstin} ${a.city}`) }))}
            placeholder="Search customer by name, GSTIN or city…" footer={<Link href="/sell/customers?new=1" target="_blank" className="block rounded px-2 py-1.5 text-xs text-info hover:bg-surface-2">+ New customer (opens in a new tab)</Link>} />
        </Field>
        <Field label="Date" htmlFor="d-date" required error={e.docDate?.message}><Input id="d-date" type="date" className="font-mono" {...register("docDate")} /></Field>
        <Field label="Type of sale" htmlFor="d-kind"><NativeSelect id="d-kind" {...register("kind")} disabled={linked}>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></Field>

        <Field label="Bill to" htmlFor="d-bill" required error={e.billingAddressId?.message} fetchedFrom={billing ? `customer · ${billing.gstin || "unregistered"}` : undefined}>
          <NativeSelect id="d-bill" {...register("billingAddressId")} disabled={!customer}>
            <option value="">Select…</option>{billingAddrs.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Ship to / site" htmlFor="d-ship">
          <NativeSelect id="d-ship" {...register("shippingAddressId")} disabled={!customer}>
            <option value="">Same as billing</option>{customer?.addresses.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Contact" htmlFor="d-contact">
          <NativeSelect id="d-contact" {...register("contactId")} disabled={!customer}><option value="">—</option>{customer?.contacts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect>
        </Field>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Place of supply</span>
          <span className="flex h-ctl items-center gap-2 text-sm">
            <span className="font-mono text-xs">{pos}</span> {GST_STATES[pos] ?? "—"}
            <Badge tone={totals.isInterState ? "info" : "neutral"}>{totals.isInterState ? "IGST" : "CGST + SGST"}</Badge>
          </span>
          <span className="text-xs text-subtle">{w.kind === "MACHINE" ? "from delivery address" : BUSINESS_CONFIG.servicePosRule === "SITE" ? "from site address" : "from billing address"}</span>
        </div>

        {type === "QTN" && <Field label="Valid until" htmlFor="d-valid" hint={`Default ${BUSINESS_CONFIG.quoteValidityDays} days`}><Input id="d-valid" type="date" className="font-mono" {...register("validUntil")} /></Field>}
        {(type === "CPO" || type === "SO" || type === "PI") && <>
          <Field label="Customer PO no." htmlFor="d-po" required={type === "CPO"} error={e.customerPoNo?.message}><Input id="d-po" className="font-mono" {...register("customerPoNo")} /></Field>
          <Field label="PO date" htmlFor="d-podate"><Input id="d-podate" type="date" className="font-mono" {...register("customerPoDate")} /></Field>
        </>}
        {type !== "QTN" && <Field label="Delivery by" htmlFor="d-deliv"><Input id="d-deliv" type="date" className="font-mono" {...register("deliveryDate")} /></Field>}
        <Field label="Subject" htmlFor="d-subj" className={type === "QTN" ? "lg:col-span-2" : "lg:col-span-1"}><Input id="d-subj" placeholder="e.g. Offer for 6000 LPH transformer oil filtration plant" {...register("subject")} /></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-muted"><Switch checked={!!w.reverseCharge} onCheckedChange={(v) => setValue("reverseCharge", v)} aria-label="Reverse charge" /> Reverse charge</label>
      </section>

      <section className="rounded-lg border border-border bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold">Lines</h2>
          <span className="hidden text-xs text-subtle md:inline"><Kbd>Alt</Kbd>+<Kbd>N</Kbd> new · <Kbd>Ctrl</Kbd>+<Kbd>D</Kbd> duplicate · <Kbd>Ctrl</Kbd>+<Kbd>Del</Kbd> remove</span>
          <div className="ml-auto flex gap-2">
            {w.kind === "MACHINE" && !linked && <Button type="button" size="sm" variant="outline" onClick={() => setCfgOpen(true)}><Settings2 /> Configure machine</Button>}
            <Button type="button" size="sm" variant="ghost" onClick={() => lines.append(blankLine())}><Plus /> Add line</Button>
          </div>
        </div>
        {e.lines?.message && <p role="alert" className="px-3 pt-2 text-xs text-danger">{e.lines.message}</p>}
        <div className="overflow-x-auto" onKeyDown={gridKeys} role="group" aria-label="Document lines">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-border">
                <th className="w-8 px-2 py-1.5">#</th><th className="px-2 py-1.5">Item &amp; description</th><th className="w-24 px-2 py-1.5">HSN/SAC</th>
                <th className="w-20 px-2 py-1.5 text-right">Qty</th><th className="w-16 px-2 py-1.5">Unit</th><th className="w-32 px-2 py-1.5 text-right">Rate</th>
                <th className="w-16 px-2 py-1.5 text-right">Disc %</th><th className="w-16 px-2 py-1.5 text-right">GST %</th><th className="w-32 px-2 py-1.5 text-right">Amount</th><th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {lines.fields.map((f, i) => {
                const l = w.lines?.[i];
                const le = e.lines?.[i];
                const it = l?.itemId ? itemById.get(l.itemId) : undefined;
                const net = new Decimal(safe(l?.rate)).mul(new Decimal(100).sub(safe(l?.discountPct)).div(100));
                const src = l?.sourceLineId ? initial?.sourcePrices?.[l.sourceLineId] : undefined;
                const carried = !!src && keepsApprovedPrice({ rate: safe(l?.rate), discountPct: safe(l?.discountPct), source: src });
                const belowFloor = !carried && it && Number(it.floorPrice) > 0 && net.lt(it.floorPrice);
                return (
                  <tr key={f.id} data-row={i} className="border-b border-border align-top last:border-0">
                    <td className="px-2 py-1.5 font-mono text-xs text-subtle">{i + 1}</td>
                    <td className="px-1 py-1">
                      {!l?.sourceLineId && <Combobox aria-label={`Item for line ${i + 1}`} value={l?.itemId} onChange={(v) => pickItem(i, v)} options={itemOptions} placeholder="Pick item, or type a free-text description below" className="h-8 border-transparent hover:border-border" />}
                      <textarea aria-label={`Description line ${i + 1}`} rows={Math.min(4, (l?.description ?? "").split("\n").length)} className={cn(cellInput, "mt-0.5 h-auto min-h-8 resize-y py-1 leading-snug")} aria-invalid={!!le?.description} {...register(`lines.${i}.description`)} />
                      {l?.sourceLineId && <p className="px-1.5 text-xs text-subtle"><Link2 className="mr-1 inline size-3" />from {initial?.sourceLabels?.[l.sourceLineId] ?? "source"}{src && (carried ? " · approved price" : " · price changed, approval rules apply")}</p>}
                      {le?.description && <p className="px-1.5 text-xs text-danger">{le.description.message}</p>}
                    </td>
                    <td className="px-1 py-1"><input aria-label={`HSN line ${i + 1}`} className={cn(cellInput, "font-mono")} aria-invalid={!!le?.hsnSac} title={le?.hsnSac?.message} {...register(`lines.${i}.hsnSac`)} /></td>
                    <td className="px-1 py-1"><input aria-label={`Quantity line ${i + 1}`} inputMode="decimal" className={cn(cellInput, "text-right font-mono")} aria-invalid={!!le?.qty} title={le?.qty?.message} {...register(`lines.${i}.qty`)} /></td>
                    <td className="px-1 py-1"><input aria-label={`Unit line ${i + 1}`} className={cn(cellInput, "font-mono uppercase")} {...register(`lines.${i}.uomCode`)} /></td>
                    <td className="px-1 py-1">
                      <input aria-label={`Rate line ${i + 1}`} inputMode="decimal" className={cn(cellInput, "text-right font-mono")} aria-invalid={!!le?.rate} title={le?.rate?.message} {...register(`lines.${i}.rate`)} />
                      {belowFloor && <p className="px-1.5 text-right text-[11px] text-accent-text">below floor · needs approval</p>}
                    </td>
                    <td className="px-1 py-1"><input aria-label={`Discount line ${i + 1}`} inputMode="decimal" className={cn(cellInput, "text-right font-mono")} aria-invalid={!!le?.discountPct} {...register(`lines.${i}.discountPct`)} /></td>
                    <td className="px-1 py-1">
                      <select aria-label={`GST line ${i + 1}`} className={cn(cellInput, "text-right font-mono")} {...register(`lines.${i}.taxRatePct`)}>
                        {["0", "5", "12", "18", "28"].map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-right"><Amount value={totals.lines[i]?.taxable ?? "0"} /></td>
                    <td className="px-1 py-1">
                      <div className="flex">
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Duplicate line ${i + 1}`} title="Duplicate (Ctrl+D)" onClick={() => lines.insert(i + 1, { ...getValues(`lines.${i}`), sourceLineId: null })}><Copy /></Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} title="Remove (Ctrl+Del)" disabled={lines.fields.length === 1} onClick={() => lines.remove(i)}><Trash2 /></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="space-y-3 rounded-lg border border-border bg-surface p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">Terms</h2>
          {TERM_FIELDS.map((t) => {
            const templates = data.terms.filter((x) => x.kind === t.kind);
            return (
              <Field key={t.name} label={t.label} htmlFor={`d-${t.name}`}>
                <div className="space-y-1">
                  {templates.length > 0 && (
                    <NativeSelect aria-label={`${t.label} template`} className="h-7 w-auto text-xs" value="" onChange={(ev) => { const tpl = templates.find((x) => x.id === ev.target.value); if (tpl) setValue(t.name, tpl.body, { shouldDirty: true }); }}>
                      <option value="">Insert template…</option>{templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </NativeSelect>
                  )}
                  <Textarea id={`d-${t.name}`} rows={2} {...register(t.name)} />
                </div>
              </Field>
            );
          })}
          <Field label="Notes (printed)" htmlFor="d-notes"><Textarea id="d-notes" rows={2} {...register("notes")} /></Field>
          <Field label="Internal notes (not printed)" htmlFor="d-inotes"><Textarea id="d-inotes" rows={2} {...register("internalNotes")} /></Field>
        </section>
        <section className="h-fit rounded-lg border border-border bg-surface p-4 lg:sticky lg:top-4" aria-label="Totals">
          <h2 className="mb-3 text-sm font-semibold">Totals</h2>
          <dl className="space-y-1.5 text-sm">
            <Row k="Gross" v={totals.subtotal} />
            {Number(totals.discountTotal) > 0 && <Row k="Discount" v={`-${totals.discountTotal}`} />}
            <Row k="Taxable value" v={totals.taxableTotal} strong />
            {totals.isInterState ? <Row k="IGST" v={totals.igstTotal} /> : <><Row k="CGST" v={totals.cgstTotal} /><Row k="SGST" v={totals.sgstTotal} /></>}
            {Number(totals.roundOff) !== 0 && <Row k="Round off" v={totals.roundOff} />}
            <div className="mt-2 flex items-baseline justify-between border-t border-border pt-2"><dt className="font-semibold">Grand total</dt><dd className="font-mono text-lg font-semibold">{formatINR(totals.grandTotal)}</dd></div>
            {w.reverseCharge && <p className="text-xs text-muted">Tax payable by recipient under reverse charge.</p>}
          </dl>
          <p className="mt-2 text-xs text-muted">{amountInWords(totals.grandTotal)}</p>
          {totals.byRate.length > 1 && (
            <table className="mt-3 w-full text-xs text-muted"><tbody>{totals.byRate.map((r) => <tr key={r.ratePct}><td>GST {Number(r.ratePct)}%</td><td className="text-right font-mono">{formatINR(r.taxable)}</td></tr>)}</tbody></table>
          )}
        </section>
      </div>

      <div className="sticky -bottom-5 z-30 -mx-5 -mb-5 border-t border-border bg-surface/95 backdrop-blur">
        <div className="flex items-center gap-2 px-5 py-2.5">
          <span className="mr-auto text-xs text-subtle"><Kbd>Ctrl</Kbd>+<Kbd>S</Kbd> save draft · <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> save &amp; submit</span>
          <span className="hidden font-mono text-sm md:inline">{formatINR(totals.grandTotal)}</span>
          <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
          <Button type="submit" variant="outline" disabled={!!busy}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save draft</Button>
          <Button type="button" variant="primary" disabled={!!busy} onClick={() => void onSubmit()}>{busy === "submit" ? <Loader2 className="animate-spin" /> : <Send />} Save &amp; submit</Button>
        </div>
      </div>
      <ConfiguratorDialog open={cfgOpen} onOpenChange={setCfgOpen} items={configItems} onAdd={(added) => {
        const current = getValues("lines");
        const isBlank = current.length === 1 && !current[0]!.itemId && !current[0]!.description;
        if (isBlank) lines.remove(0);
        for (const a of added) {
          const it = itemById.get(a.itemId)!;
          lines.append({ itemId: it.id, description: it.description ? `${it.name}\n${it.description}` : it.name, hsnSac: it.hsnSac, uomCode: it.uomCode, qty: a.qty, rate: a.rate, discountPct: "0", taxRatePct: String(Number(it.ratePct)), sourceLineId: null });
        }
        if (!getValues("subject")) setValue("subject", `Offer for ${added[0]!.name}`);
        toast.success(`${added.length} lines added from the configurator`);
      }} />
    </form>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className="flex items-baseline justify-between"><dt className={strong ? "font-medium" : "text-muted"}>{k}</dt><dd className={cn("font-mono", strong && "font-medium")}>{formatINR(v)}</dd></div>;
}
