"use client";
import * as React from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, Plus, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/overlay";
import { StateSelect } from "./state-select";
import { customerSchema, CUSTOMER_TYPES, CUSTOMER_TYPE_LABEL, type CustomerInput } from "@/lib/schemas/masters";
import { GST_STATES, validateGstin } from "@/lib/gstin";
import { gstinLookupAction, saveCustomerAction } from "@/server/actions/masters";

const blankAddress = (first = false): CustomerInput["addresses"][number] => ({ label: first ? "Head office" : "", kind: "BOTH", gstin: "", line1: "", line2: "", city: "", state: "", stateCode: "", pincode: "", isDefaultBilling: first, isDefaultShipping: first });

export function CustomerForm({ initial, priceLists, salespeople, onSaved, onCancel }: {
  initial?: CustomerInput;
  priceLists: { id: string; name: string }[];
  salespeople: { id: string; name: string }[];
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const form = useForm<CustomerInput>({
    resolver: zodResolver(customerSchema) as never,
    defaultValues: initial ?? { name: "", type: "INDUSTRIAL", pan: "", phone: "", email: "", website: "", paymentTermsDays: 30, creditLimit: "0", openingBalance: "0", priceListId: priceLists[0]?.id ?? "", salespersonId: "", notes: "", addresses: [blankAddress(true)], contacts: [] },
  });
  const { register, handleSubmit, formState, setError, setValue, getValues, watch } = form;
  const addresses = useFieldArray({ control: form.control, name: "addresses" });
  const contacts = useFieldArray({ control: form.control, name: "contacts" });
  const [warnings, setWarnings] = React.useState<string[] | null>(null);
  const [gstOk, setGstOk] = React.useState<Record<number, string>>({});
  const e = formState.errors;

  const save = async (v: CustomerInput, confirmDuplicate = false) => {
    const r = await saveCustomerAction({ ...v, id: initial?.id, confirmDuplicate });
    if (!r.ok) {
      if (r.warnings?.length) { setWarnings(r.warnings); return; }
      for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as never, { message: m });
      toast.error(r.error);
      return;
    }
    toast.success(initial?.id ? "Customer updated" : "Customer created");
    onSaved(r.data!.id);
  };
  const submit = handleSubmit((v) => save(v));

  const onGstinBlur = async (i: number) => {
    const raw = (getValues(`addresses.${i}.gstin`) ?? "").trim().toUpperCase();
    setValue(`addresses.${i}.gstin`, raw);
    if (!raw) { setGstOk((s) => ({ ...s, [i]: "" })); return; }
    const g = validateGstin(raw);
    if (!g.valid) { setError(`addresses.${i}.gstin`, { message: g.error }); return; }
    form.clearErrors(`addresses.${i}.gstin`);
    setValue(`addresses.${i}.stateCode`, g.stateCode, { shouldDirty: true });
    setValue(`addresses.${i}.state`, g.stateName);
    if (!getValues("pan")) setValue("pan", g.pan, { shouldDirty: true });
    setGstOk((s) => ({ ...s, [i]: `Valid · ${g.stateName} · PAN ${g.pan}` }));
    const look = await gstinLookupAction(raw).catch(() => null);
    if (look?.source === "provider" && look.legalName && !getValues("name")) setValue("name", look.legalName, { shouldDirty: true });
  };

  const setDefault = (i: number, key: "isDefaultBilling" | "isDefaultShipping") => {
    getValues("addresses").forEach((_, j) => setValue(`addresses.${j}.${key}`, j === i, { shouldDirty: true }));
  };
  const addrList = watch("addresses");

  return (
    <form onSubmit={submit} onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") { ev.preventDefault(); void submit(); } }} className="flex h-full flex-col" noValidate>
      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {warnings && (
          <div role="alert" className="rounded-lg border border-accent bg-accent-soft p-3 text-sm">
            <p className="flex items-center gap-2 font-medium text-accent-text"><AlertTriangle className="size-4" /> This may be a duplicate</p>
            <p className="mt-1 text-muted">Similar customers already exist: <b className="text-foreground">{warnings.join(", ")}</b>.</p>
            <div className="mt-2 flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setWarnings(null)}>Go back</Button>
              <Button type="button" size="sm" variant="primary" onClick={handleSubmit((v) => save(v, true))}>It is a different customer, save</Button>
            </div>
          </div>
        )}
        <section className="grid grid-cols-2 gap-3">
          <Field label="Customer name" htmlFor="c-name" required error={e.name?.message} className="col-span-2"><Input id="c-name" autoFocus aria-invalid={!!e.name} {...register("name")} /></Field>
          <Field label="Type" htmlFor="c-type"><NativeSelect id="c-type" {...register("type")}>{CUSTOMER_TYPES.map((t) => <option key={t} value={t}>{CUSTOMER_TYPE_LABEL[t]}</option>)}</NativeSelect></Field>
          <Field label="PAN" htmlFor="c-pan" error={e.pan?.message} hint="Filled from the GSTIN"><Input id="c-pan" className="font-mono uppercase" aria-invalid={!!e.pan} {...register("pan")} /></Field>
          <Field label="Phone" htmlFor="c-phone"><Input id="c-phone" {...register("phone")} /></Field>
          <Field label="Email" htmlFor="c-email" error={e.email?.message}><Input id="c-email" type="email" {...register("email")} /></Field>
          <Field label="Payment terms (days)" htmlFor="c-terms" error={e.paymentTermsDays?.message}><Input id="c-terms" type="number" min={0} className="font-mono" {...register("paymentTermsDays")} /></Field>
          <Field label="Credit limit (₹)" htmlFor="c-credit" error={e.creditLimit?.message} hint="0 = no limit"><Input id="c-credit" inputMode="decimal" className="font-mono" {...register("creditLimit")} /></Field>
          <Field label="Opening receivable (₹)" htmlFor="c-ob" error={e.openingBalance?.message} hint="Outstanding carried over from STERP"><Input id="c-ob" inputMode="decimal" className="font-mono" {...register("openingBalance")} /></Field>
          <Field label="Price list" htmlFor="c-pl"><NativeSelect id="c-pl" {...register("priceListId")}><option value="">Default</option>{priceLists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></Field>
          <Field label="Salesperson" htmlFor="c-sp"><NativeSelect id="c-sp" {...register("salespersonId")}><option value="">—</option>{salespeople.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></Field>
          <Field label="Website" htmlFor="c-web"><Input id="c-web" {...register("website")} /></Field>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle">Addresses &amp; GSTINs</h3>
            <Button type="button" size="sm" variant="ghost" onClick={() => addresses.append(blankAddress())}><Plus /> Add address</Button>
          </div>
          {e.addresses?.message && <p role="alert" className="mb-2 text-xs text-danger">{e.addresses.message}</p>}
          <div className="space-y-3">
            {addresses.fields.map((f, i) => {
              const ae = e.addresses?.[i];
              const a = addrList[i];
              return (
                <fieldset key={f.id} className="grid grid-cols-6 gap-3 rounded-lg border border-border p-3">
                  <legend className="sr-only">Address {i + 1}</legend>
                  <Field label="Label" htmlFor={`a-${i}-label`} error={ae?.label?.message} className="col-span-2"><Input id={`a-${i}-label`} placeholder="Head office / site" {...register(`addresses.${i}.label`)} /></Field>
                  <Field label="Used for" htmlFor={`a-${i}-kind`} className="col-span-2">
                    <NativeSelect id={`a-${i}-kind`} {...register(`addresses.${i}.kind`)}><option value="BOTH">Billing &amp; site</option><option value="BILLING">Billing only</option><option value="SITE">Site / delivery only</option></NativeSelect>
                  </Field>
                  <div className="col-span-2 flex items-end justify-end gap-1">
                    <Button type="button" size="sm" variant={a?.isDefaultBilling ? "subtle" : "ghost"} onClick={() => setDefault(i, "isDefaultBilling")} disabled={a?.kind === "SITE"} title="Default billing address"><Star className={a?.isDefaultBilling ? "fill-current" : ""} /> Bill</Button>
                    <Button type="button" size="sm" variant={a?.isDefaultShipping ? "subtle" : "ghost"} onClick={() => setDefault(i, "isDefaultShipping")} title="Default delivery address"><Star className={a?.isDefaultShipping ? "fill-current" : ""} /> Ship</Button>
                    {addresses.fields.length > 1 && <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove address ${i + 1}`} onClick={() => addresses.remove(i)}><Trash2 /></Button>}
                  </div>
                  <Field label="GSTIN" htmlFor={`a-${i}-gstin`} error={ae?.gstin?.message} hint={gstOk[i] ? undefined : "Leave blank if unregistered"} className="col-span-3">
                    <Input id={`a-${i}-gstin`} className="font-mono uppercase" maxLength={15} aria-invalid={!!ae?.gstin} {...register(`addresses.${i}.gstin`, { onBlur: () => void onGstinBlur(i) })} />
                  </Field>
                  <div className="col-span-3 flex items-center pt-5 text-xs text-success">{gstOk[i] && !ae?.gstin && <><CheckCircle2 className="mr-1 size-3.5" />{gstOk[i]}</>}</div>
                  <Field label="Address" htmlFor={`a-${i}-l1`} error={ae?.line1?.message} className="col-span-6"><Input id={`a-${i}-l1`} {...register(`addresses.${i}.line1`)} /></Field>
                  <Field label="Address line 2" htmlFor={`a-${i}-l2`} className="col-span-6"><Input id={`a-${i}-l2`} {...register(`addresses.${i}.line2`)} /></Field>
                  <Field label="City" htmlFor={`a-${i}-city`} error={ae?.city?.message} className="col-span-2"><Input id={`a-${i}-city`} {...register(`addresses.${i}.city`)} /></Field>
                  <Field label="State" htmlFor={`a-${i}-state`} error={ae?.stateCode?.message} className="col-span-2">
                    <StateSelect id={`a-${i}-state`} {...register(`addresses.${i}.stateCode`, { onChange: (ev) => setValue(`addresses.${i}.state`, GST_STATES[ev.target.value] ?? "") })} />
                  </Field>
                  <Field label="Pincode" htmlFor={`a-${i}-pin`} error={ae?.pincode?.message} className="col-span-2"><Input id={`a-${i}-pin`} inputMode="numeric" maxLength={6} className="font-mono" {...register(`addresses.${i}.pincode`)} /></Field>
                </fieldset>
              );
            })}
          </div>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle">Contacts</h3>
            <Button type="button" size="sm" variant="ghost" onClick={() => contacts.append({ name: "", designation: "", phone: "", email: "", isPrimary: contacts.fields.length === 0 })}><Plus /> Add contact</Button>
          </div>
          {contacts.fields.length === 0 && <p className="text-sm text-muted">No contacts yet.</p>}
          <div className="space-y-2">
            {contacts.fields.map((f, i) => {
              const ce = e.contacts?.[i];
              return (
                <div key={f.id} className="grid grid-cols-12 items-end gap-2">
                  <Field label="Name" htmlFor={`p-${i}-name`} error={ce?.name?.message} className="col-span-3"><Input id={`p-${i}-name`} {...register(`contacts.${i}.name`)} /></Field>
                  <Field label="Designation" htmlFor={`p-${i}-des`} className="col-span-2"><Input id={`p-${i}-des`} {...register(`contacts.${i}.designation`)} /></Field>
                  <Field label="Mobile" htmlFor={`p-${i}-ph`} className="col-span-2"><Input id={`p-${i}-ph`} {...register(`contacts.${i}.phone`)} /></Field>
                  <Field label="Email" htmlFor={`p-${i}-em`} error={ce?.email?.message} className="col-span-3"><Input id={`p-${i}-em`} {...register(`contacts.${i}.email`)} /></Field>
                  <label className="col-span-1 flex h-ctl items-center gap-1 text-xs text-muted">
                    <Checkbox checked={!!watch(`contacts.${i}.isPrimary`)} onCheckedChange={(v) => (getValues("contacts") ?? []).forEach((_, j) => setValue(`contacts.${j}.isPrimary`, j === i ? !!v : false))} aria-label="Primary contact" /> Main
                  </label>
                  <Button type="button" size="icon-sm" variant="ghost" className="col-span-1 mb-1" aria-label={`Remove contact ${i + 1}`} onClick={() => contacts.remove(i)}><Trash2 /></Button>
                </div>
              );
            })}
          </div>
        </section>
        <Field label="Notes" htmlFor="c-notes"><Textarea id="c-notes" rows={2} {...register("notes")} /></Field>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
        <span className="mr-auto text-xs text-subtle">Ctrl+S to save</span>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={formState.isSubmitting}>{formState.isSubmitting && <Loader2 className="animate-spin" />} {initial?.id ? "Save changes" : "Create customer"}</Button>
      </div>
    </form>
  );
}
