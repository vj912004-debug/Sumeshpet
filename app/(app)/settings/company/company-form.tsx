"use client";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { z } from "zod";
import { companySchema } from "@/lib/schemas/settings";
import { validateGstin, GST_STATES } from "@/lib/gstin";
import { updateCompany } from "@/server/actions/settings";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

type Values = z.input<typeof companySchema>;

export function CompanyForm({ initial, canEdit }: { initial: Values; canEdit: boolean }) {
  const { register, handleSubmit, control, setValue, setError, formState } = useForm<Values>({ resolver: zodResolver(companySchema), defaultValues: initial });
  const gstin = useWatch({ control, name: "gstin" }) ?? "";
  const g = gstin.length === 15 ? validateGstin(gstin) : null;
  const e = formState.errors;

  // Derive state + PAN from a valid GSTIN — "enter once, fills everywhere".
  const onGstinBlur = () => {
    if (g?.valid) {
      setValue("stateCode", g.stateCode, { shouldDirty: true });
      setValue("state", g.stateName, { shouldDirty: true });
      setValue("pan", g.pan, { shouldDirty: true });
    }
  };

  const submit = handleSubmit(async (v) => {
    const r = await updateCompany(v);
    if (!r.ok) {
      for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as keyof Values, { message: m });
      toast.error(r.error);
      return;
    }
    toast.success("Company details saved");
  });

  return (
    <form
      onSubmit={submit}
      onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") { ev.preventDefault(); void submit(); } }}
      noValidate
    >
      <fieldset disabled={!canEdit || formState.isSubmitting} className="grid gap-3 sm:grid-cols-2">
        <Field label="Legal name" htmlFor="c-legal" required error={e.legalName?.message} className="sm:col-span-2"><Input id="c-legal" {...register("legalName")} /></Field>
        <Field label="Trade name" htmlFor="c-trade"><Input id="c-trade" {...register("tradeName")} /></Field>
        <Field
          label="GSTIN"
          htmlFor="c-gstin"
          required
          error={e.gstin?.message ?? (g && !g.valid ? g.error : undefined)}
          hint={g?.valid ? `Valid · ${g.stateName}` : "15 characters; state and PAN are derived from it."}
        >
          <div className="relative">
            <Input id="c-gstin" className="font-mono uppercase" maxLength={15} aria-invalid={!!e.gstin || (g ? !g.valid : false)} {...register("gstin", { onBlur: onGstinBlur })} />
            {g?.valid && <CheckCircle2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-success" aria-label="GSTIN valid" />}
          </div>
        </Field>
        <Field label="PAN" htmlFor="c-pan" required error={e.pan?.message} fetchedFrom={g?.valid ? "GSTIN" : undefined}><Input id="c-pan" className="font-mono uppercase" {...register("pan")} /></Field>
        <Field label="State" htmlFor="c-state" required fetchedFrom={g?.valid ? "GSTIN" : undefined}>
          <NativeSelect id="c-state" {...register("stateCode", { onChange: (ev) => setValue("state", GST_STATES[ev.target.value] ?? "") })}>
            {Object.entries(GST_STATES).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Address line 1" htmlFor="c-a1" required error={e.addressLine1?.message} className="sm:col-span-2"><Input id="c-a1" {...register("addressLine1")} /></Field>
        <Field label="Address line 2" htmlFor="c-a2" className="sm:col-span-2"><Input id="c-a2" {...register("addressLine2")} /></Field>
        <Field label="City" htmlFor="c-city" required error={e.city?.message}><Input id="c-city" {...register("city")} /></Field>
        <Field label="Pincode" htmlFor="c-pin" required error={e.pincode?.message}><Input id="c-pin" className="font-mono" inputMode="numeric" maxLength={6} {...register("pincode")} /></Field>
        <Field label="Phone" htmlFor="c-phone"><Input id="c-phone" {...register("phone")} /></Field>
        <Field label="Email" htmlFor="c-email" error={e.email?.message}><Input id="c-email" type="email" {...register("email")} /></Field>
        <Field label="Website" htmlFor="c-web" className="sm:col-span-2"><Input id="c-web" {...register("website")} /></Field>
      </fieldset>
      {canEdit && (
        <div className="mt-4 flex items-center justify-end gap-3">
          <span className="text-xs text-subtle">Ctrl+S to save</span>
          <Button type="submit" variant="primary" disabled={formState.isSubmitting || !formState.isDirty}>
            {formState.isSubmitting && <Loader2 className="animate-spin" />} Save changes
          </Button>
        </div>
      )}
    </form>
  );
}
