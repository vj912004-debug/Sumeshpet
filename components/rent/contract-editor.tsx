"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { Switch } from "@/components/ui/overlay";
import { useAction } from "@/components/ui/use-action";
import { addDays, addMonths, daysInclusive, todayIst } from "@/lib/dates";
import { clashMessage, findClashes } from "@/lib/availability";
import { formatINR } from "@/lib/format";
import { saveContractAction } from "@/server/actions/rent";
import type { ContractEditorData } from "@/server/queries/rent";
import type { ContractInput } from "@/lib/schemas/rent";

type Line = { id?: string; machineId: string; rate: string; description: string };

export function ContractEditor({ data, initial, docNo, showCost }: { data: ContractEditorData; initial: ContractInput; docNo?: string; showCost: boolean }) {
  const router = useRouter();
  const { run, busy, errors } = useAction();
  const [v, setV] = React.useState(initial);
  const [lines, setLines] = React.useState<Line[]>(initial.lines.map((l) => ({ id: l.id, machineId: l.machineId, rate: l.rate, description: l.description ?? "" })));
  const set = <K extends keyof ContractInput>(k: K, val: ContractInput[K]) => setV((p) => ({ ...p, [k]: val }));
  const inp = (k: keyof ContractInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set(k, e.target.value as never);
  const customer = data.customers.find((c) => c.id === v.customerId);
  const machineOf = (id: string) => data.machines.find((m) => m.id === id);
  const days = v.endDate >= v.startDate ? daysInclusive(v.startDate, v.endDate) : 0;

  const pickCustomer = (id: string) => {
    const c = data.customers.find((x) => x.id === id)!;
    const bill = c.addresses.find((a) => a.isDefaultBilling && a.kind !== "SITE") ?? c.addresses.find((a) => a.kind !== "SITE");
    const site = c.addresses.find((a) => a.kind === "SITE") ?? c.addresses.find((a) => a.isDefaultShipping) ?? bill;
    setV((p) => ({ ...p, customerId: id, billingAddressId: bill?.id ?? "", siteAddressId: site?.id ?? "", contactId: c.contacts.find((x) => x.isPrimary)?.id ?? "" }));
  };
  const pickMachine = (i: number, id: string) => {
    const m = machineOf(id)!;
    setLines((p) => p.map((l, j) => (j === i ? { ...l, machineId: id, rate: m.rateCard ? (v.billingBasis === "DAY" ? m.rateCard.dayRate : v.billingBasis === "WEEK" ? m.rateCard.weekRate : m.rateCard.monthRate) : l.rate, description: m.itemName.replace(/\s*\(per (month|day|week)\)/i, "") } : l)));
    if (m.rateCard) {
      const deposit = lines.reduce((s, l, j) => s + Number((j === i ? m : machineOf(l.machineId))?.rateCard?.depositAmount ?? 0), 0) + (i >= lines.length ? Number(m.rateCard.depositAmount) : 0);
      setV((p) => ({ ...p, depositAmount: deposit.toFixed(2), minDays: Math.max(Number(p.minDays) || 1, m.rateCard!.minDays), operatorDayRate: p.operatorRequired ? m.rateCard!.operatorDayRate : p.operatorDayRate }));
    }
  };
  const clashes = lines.map((l) => {
    if (!l.machineId || !days) return null;
    const c = findClashes(data.blocks, l.machineId, v.startDate, v.endDate);
    const m = machineOf(l.machineId);
    return c.length && m ? clashMessage(`${m.code}`, c, data.blocks, l.machineId, v.startDate, v.endDate) : null;
  });
  const used = new Set(lines.map((l) => l.machineId));
  const machineOptions = (cur: string) => data.machines.filter((m) => m.id === cur || !used.has(m.id)).map((m) => {
    const busyNow = days ? findClashes(data.blocks, m.id, v.startDate, v.endDate).length > 0 : false;
    return { value: m.id, label: `${m.code} · ${m.name}`, hint: busyNow ? "busy" : "free", keywords: [m.itemName] };
  });
  const monthly = lines.reduce((s, l) => s + Number(l.rate || 0), 0);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const r = await run(() => saveContractAction({ ...v, lines }), { success: v.id ? "Contract saved" : "Draft contract created", refresh: false });
    if (r) router.push(`/rent/contracts/${r.id}`);
  };

  return (
    <form onSubmit={submit} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); void submit(); } }} className="mx-auto w-full max-w-5xl space-y-5 pb-10" noValidate>
      <PageHeader title={docNo ? `Edit ${docNo}` : "New rental contract"} description="A draft holds nothing. Confirming the contract books the machines on the timeline after a clash check." actions={<><Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save draft <kbd className="ml-1 hidden font-mono text-[10px] opacity-70 sm:inline">Ctrl S</kbd></Button></>} />
      <section className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-3">
        <Field label="Customer" required error={errors.customerId} className="sm:col-span-2"><Combobox value={v.customerId} onChange={pickCustomer} options={data.customers.map((c) => ({ value: c.id, label: c.name, hint: c.code }))} placeholder="Pick a customer" invalid={!!errors.customerId} aria-label="Customer" /></Field>
        <Field label="Contract date" error={errors.docDate}><Input type="date" value={v.docDate} onChange={inp("docDate")} /></Field>
        <Field label="Bill to" required error={errors.billingAddressId}><NativeSelect value={v.billingAddressId} onChange={inp("billingAddressId")} disabled={!customer}><option value="">—</option>{customer?.addresses.filter((a) => a.kind !== "SITE").map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}</NativeSelect></Field>
        <Field label="Site (place of supply)" required error={errors.siteAddressId}><NativeSelect value={v.siteAddressId} onChange={inp("siteAddressId")} disabled={!customer}><option value="">—</option>{customer?.addresses.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}</NativeSelect></Field>
        <Field label="Contact"><NativeSelect value={v.contactId ?? ""} onChange={inp("contactId")} disabled={!customer}><option value="">—</option>{customer?.contacts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></Field>
        <Field label="Customer PO no."><Input value={v.customerPoNo ?? ""} onChange={inp("customerPoNo")} className="font-mono" /></Field>
        <Field label="PO date"><Input type="date" value={v.customerPoDate ?? ""} onChange={inp("customerPoDate")} /></Field>
      </section>

      <section className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-4">
        <Field label="Start (planned dispatch)" required error={errors.startDate}><Input type="date" value={v.startDate} onChange={inp("startDate")} /></Field>
        <Field label="End" required error={errors.endDate} hint={days ? `${days} days` : undefined}><Input type="date" value={v.endDate} onChange={inp("endDate")} /></Field>
        <Field label="Quick length"><div className="flex gap-1">{[1, 2, 3, 6].map((n) => <Button key={n} type="button" size="sm" variant="subtle" onClick={() => set("endDate", addDays(addMonths(v.startDate, n), -1))}>{n}m</Button>)}</div></Field>
        <Field label="Billing basis"><NativeSelect value={v.billingBasis} onChange={inp("billingBasis")}><option value="MONTH">Per month (pro-rata)</option><option value="WEEK">Per week</option><option value="DAY">Per day</option></NativeSelect></Field>
        <Field label="Minimum period (days)" error={errors.minDays}><Input inputMode="numeric" value={String(v.minDays)} onChange={(e) => set("minDays", e.target.value as never)} /></Field>
        <Field label="Security deposit (₹)" error={errors.depositAmount}><Input inputMode="decimal" value={v.depositAmount} onChange={inp("depositAmount")} className="font-mono" /></Field>
        <Field label="Transport charges (₹)" error={errors.transportCharges} hint="Billed once with the first invoice"><Input inputMode="decimal" value={v.transportCharges} onChange={inp("transportCharges")} className="font-mono" /></Field>
        {showCost && <Field label="Transport cost to us (₹)" hint="For the contract P&L"><Input inputMode="decimal" value={v.transportCost} onChange={inp("transportCost")} className="font-mono" /></Field>}
        <div className="flex items-end gap-3 sm:col-span-2">
          <label className="flex h-ctl items-center gap-2 text-sm"><Switch checked={!!v.operatorRequired} onCheckedChange={(c) => set("operatorRequired", c)} /> Operator</label>
          {v.operatorRequired && <Field label="Operator per machine-day (₹)" className="flex-1"><Input inputMode="decimal" value={v.operatorDayRate} onChange={inp("operatorDayRate")} className="font-mono" /></Field>}
        </div>
      </section>

      <section className="space-y-2 rounded-lg border border-border bg-surface p-4">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Machines</h2><span className="text-xs text-muted">Total {formatINR(monthly, 0)} {v.billingBasis === "MONTH" ? "per month" : v.billingBasis === "WEEK" ? "per week" : "per day"}</span></div>
        {errors.lines && <p className="text-xs text-danger">{errors.lines}</p>}
        {lines.map((l, i) => (
          <div key={i} className="rounded-md border border-border p-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_150px_32px]">
              <Combobox value={l.machineId} onChange={(id) => pickMachine(i, id)} options={machineOptions(l.machineId)} placeholder="Pick a fleet machine" aria-label={`Machine ${i + 1}`} />
              <Input value={l.description} onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="Description on invoice" aria-label="Description" />
              <Input value={l.rate} onChange={(e) => setLines((p) => p.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} inputMode="decimal" className="text-right font-mono" aria-label="Rate" />
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove machine" onClick={() => setLines((p) => p.filter((_, j) => j !== i))} disabled={lines.length === 1}><Trash2 /></Button>
            </div>
            {l.machineId && (clashes[i] ? <p className="mt-1.5 flex items-start gap-1 text-xs text-danger" role="alert"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{clashes[i]}</p> : days > 0 && <p className="mt-1.5 flex items-center gap-1 text-xs text-success"><CheckCircle2 className="size-3" /> Free for these dates</p>)}
            {machineOf(l.machineId)?.rateCard && Number(l.rate) < Number(machineOf(l.machineId)!.rateCard!.floorMonthRate) && v.billingBasis === "MONTH" && <p className="mt-1 text-xs text-accent-text">Below the floor rate of {formatINR(machineOf(l.machineId)!.rateCard!.floorMonthRate, 0)}.</p>}
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setLines((p) => [...p, { machineId: "", rate: "0", description: "" }])}><Plus /> Add machine</Button>
      </section>

      <section className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2">
        <Field label="Terms"><Textarea value={v.terms ?? ""} onChange={inp("terms")} rows={5} /></Field>
        <Field label="Notes"><Textarea value={v.notes ?? ""} onChange={inp("notes")} rows={5} /></Field>
      </section>
    </form>
  );
}

