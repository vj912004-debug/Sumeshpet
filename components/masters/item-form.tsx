"use client";
import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Switch } from "@/components/ui/overlay";
import { itemSchema, ITEM_TYPES, ITEM_TYPE_LABEL, type ItemInput } from "@/lib/schemas/masters";
import { saveItemAction } from "@/server/actions/masters";

export function ItemForm({ initial, taxRates, uoms, priceLists, showCost, onSaved, onCancel }: {
  initial?: ItemInput; taxRates: { id: string; name: string }[]; uoms: { id: string; code: string; name: string }[];
  priceLists: { id: string; name: string }[]; showCost: boolean; onSaved: (id: string) => void; onCancel: () => void;
}) {
  const { register, handleSubmit, formState, setError, watch, setValue } = useForm<ItemInput>({
    resolver: zodResolver(itemSchema) as never,
    defaultValues: initial ?? { code: "", name: "", description: "", type: "SPARE", hsnSac: "", taxRateId: taxRates.find((t) => t.name.includes("18"))?.id ?? taxRates[0]?.id ?? "", uomId: uoms.find((u) => u.code === "NOS")?.id ?? uoms[0]?.id ?? "", reorderLevel: "", standardCost: "0", salePrice: "0", floorPrice: "0", capacityLph: "", stages: "", mounting: "", optionGroup: "", isConfigurable: false, prices: {} },
  });
  const e = formState.errors;
  const type = watch("type");
  const isMachine = type === "FINISHED" || type === "RENTAL";
  const submit = handleSubmit(async (v) => {
    const r = await saveItemAction({ ...v, id: initial?.id });
    if (!r.ok) {
      for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as never, { message: m });
      toast.error(r.error);
      return;
    }
    toast.success(initial?.id ? "Item updated" : "Item created");
    onSaved(r.data!.id);
  });
  return (
    <form onSubmit={submit} onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") { ev.preventDefault(); void submit(); } }} className="flex h-full flex-col" noValidate>
      <div className="grid flex-1 grid-cols-2 content-start gap-3 overflow-y-auto p-4">
        <Field label="Item code" htmlFor="i-code" required error={e.code?.message}><Input id="i-code" autoFocus className="font-mono uppercase" {...register("code")} /></Field>
        <Field label="Type" htmlFor="i-type"><NativeSelect id="i-type" {...register("type")}>{ITEM_TYPES.map((t) => <option key={t} value={t}>{ITEM_TYPE_LABEL[t]}</option>)}</NativeSelect></Field>
        <Field label="Name" htmlFor="i-name" required error={e.name?.message} className="col-span-2"><Input id="i-name" {...register("name")} /></Field>
        <Field label="Description (prints on documents)" htmlFor="i-desc" className="col-span-2"><Textarea id="i-desc" rows={3} {...register("description")} /></Field>
        <Field label={type === "SERVICE" || type === "RENTAL" ? "SAC code" : "HSN code"} htmlFor="i-hsn" required error={e.hsnSac?.message}><Input id="i-hsn" inputMode="numeric" className="font-mono" {...register("hsnSac")} /></Field>
        <Field label="GST rate" htmlFor="i-tax" required error={e.taxRateId?.message}><NativeSelect id="i-tax" {...register("taxRateId")}>{taxRates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</NativeSelect></Field>
        <Field label="Unit" htmlFor="i-uom" required error={e.uomId?.message}><NativeSelect id="i-uom" {...register("uomId")}>{uoms.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}</NativeSelect></Field>
        <Field label="Reorder level" htmlFor="i-reorder" error={e.reorderLevel?.message}><Input id="i-reorder" inputMode="decimal" className="font-mono" {...register("reorderLevel")} /></Field>

        <h3 className="col-span-2 mt-2 text-xs font-semibold uppercase tracking-wider text-subtle">Pricing</h3>
        <Field label="Base sale price (₹)" htmlFor="i-sale" error={e.salePrice?.message} hint="Used when no price-list rate is set"><Input id="i-sale" inputMode="decimal" className="font-mono" {...register("salePrice")} /></Field>
        <Field label="Floor price (₹)" htmlFor="i-floor" error={e.floorPrice?.message} hint="Quoting below this needs approval (0 = none)"><Input id="i-floor" inputMode="decimal" className="font-mono" {...register("floorPrice")} /></Field>
        {showCost && <Field label="Standard cost (₹)" htmlFor="i-cost" error={e.standardCost?.message} hint="Hidden from sales and service roles"><Input id="i-cost" inputMode="decimal" className="font-mono" {...register("standardCost")} /></Field>}
        {priceLists.map((p) => (
          <Field key={p.id} label={`${p.name} rate (₹)`} htmlFor={`i-pl-${p.id}`} hint="Blank = use base price"><Input id={`i-pl-${p.id}`} inputMode="decimal" className="font-mono" {...register(`prices.${p.id}` as const)} /></Field>
        ))}

        {(isMachine || type === "OPTION") && <h3 className="col-span-2 mt-2 text-xs font-semibold uppercase tracking-wider text-subtle">Machine configurator</h3>}
        {isMachine && <>
          <Field label="Capacity (LPH)" htmlFor="i-cap" error={e.capacityLph?.message}><Input id="i-cap" type="number" className="font-mono" {...register("capacityLph")} /></Field>
          <Field label="Stages" htmlFor="i-stages" error={e.stages?.message}><NativeSelect id="i-stages" {...register("stages")}><option value="">—</option><option value="1">Single stage</option><option value="2">Double stage</option></NativeSelect></Field>
          <Field label="Mounting" htmlFor="i-mount"><NativeSelect id="i-mount" {...register("mounting")}><option value="">—</option><option value="TROLLEY">Trolley</option><option value="SKID">Skid</option><option value="VEHICLE">Vehicle mounted</option></NativeSelect></Field>
          <label className="flex items-center justify-between gap-3 self-end rounded-md border border-border px-3 py-2 text-sm">
            <span>Base model in configurator</span>
            <Switch checked={!!watch("isConfigurable")} onCheckedChange={(v) => setValue("isConfigurable", v, { shouldDirty: true })} aria-label="Base model in configurator" />
          </label>
        </>}
        {type === "OPTION" && (
          <Field label="Option group" htmlFor="i-og" hint="Automation levels are exclusive; add-ons can be combined"><NativeSelect id="i-og" {...register("optionGroup")}><option value="">—</option><option value="AUTOMATION">Automation level</option><option value="ADDON">Add-on</option></NativeSelect></Field>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
        <span className="mr-auto text-xs text-subtle">Ctrl+S to save</span>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={formState.isSubmitting}>{formState.isSubmitting && <Loader2 className="animate-spin" />} {initial?.id ? "Save changes" : "Create item"}</Button>
      </div>
    </form>
  );
}
