"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Pencil, Plus, Star, Truck } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Dialog, SheetContent, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/empty-state";
import { Attachments, DL, HistoryList } from "@/components/records/record-extras";
import { StateSelect } from "@/components/masters/state-select";
import { vendorSchema, type VendorInput } from "@/lib/schemas/masters";
import { validateGstin } from "@/lib/gstin";
import { saveVendorAction, setMasterActive } from "@/server/actions/masters";
import type { AttachmentRow, LogRow } from "@/server/queries/record";

export type VendorRow = {
  id: string; code: string; name: string; gstin: string; pan: string; line1: string; city: string; state: string; stateCode: string; pincode: string;
  phone: string; email: string; tdsSection: string; paymentTermsDays: number; rating: number | null; itemsSupplied: string; isActive: boolean;
};

const Stars = ({ n }: { n: number | null }) => n ? <span className="inline-flex text-accent" aria-label={`${n} of 5`}>{Array.from({ length: 5 }, (_, i) => <Star key={i} className={`size-3 ${i < n ? "fill-current" : "opacity-30"}`} />)}</span> : <span className="text-subtle">—</span>;

export function VendorsView({ vendors, canCreate, canEdit, logs, attachments }: { vendors: VendorRow[]; canCreate: boolean; canEdit: boolean; logs: LogRow[]; attachments: AttachmentRow[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const { selectedId, select } = useSplitSelection();
  const [editing, setEditing] = React.useState<VendorRow | "new" | null>(params.get("new") === "1" && canCreate ? "new" : null);
  const selected = vendors.find((v) => v.id === selectedId) ?? null;
  const columns = React.useMemo<ColumnDef<VendorRow, unknown>[]>(() => [
    { accessorKey: "code", header: "Code", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "name", header: "Vendor", cell: ({ getValue }) => <span className="truncate font-medium">{String(getValue())}</span> },
    { accessorKey: "gstin", header: "GSTIN", size: 170, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue() || "—")}</span> },
    { accessorKey: "city", header: "City", size: 130 },
    { accessorKey: "itemsSupplied", header: "Supplies", cell: ({ getValue }) => <span className="truncate text-muted">{String(getValue())}</span> },
    { accessorKey: "rating", header: "Rating", size: 100, cell: ({ getValue }) => <Stars n={getValue() as number | null} /> },
    { accessorKey: "isActive", header: "Status", size: 100, cell: ({ getValue }) => <StatusPill status={getValue() ? "Active" : "Inactive"} /> },
  ], []);
  return (
    <>
      <PageHeader title="Vendors" description="Suppliers of pumps, heaters, filters, vacuum parts, fabrication and services." actions={canCreate && <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New vendor</Button>} />
      <SplitView
        list={<DataTable data={vendors} columns={columns} getRowId={(v) => v.id} selectedId={selectedId} onSelect={(v) => select(v.id)} searchPlaceholder="Filter by name, GSTIN, items…" exportFileName="vendors"
          emptyState={<EmptyState icon={Truck} title="No vendors yet" description="Add the suppliers you buy from; purchase orders arrive in Phase 3." actions={canCreate ? <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New vendor</Button> : undefined} />} />}
        detailTitle={selected && <span className="flex items-center gap-2"><span className="font-mono text-xs text-muted">{selected.code}</span>{selected.name}</span>}
        detail={selected && (
          <div key={selected.id} className="space-y-5">
            <div className="flex items-center gap-2"><StatusPill status={selected.isActive ? "Active" : "Inactive"} /><Stars n={selected.rating} />{canEdit && <Button size="sm" variant="outline" className="ml-auto" onClick={() => setEditing(selected)}><Pencil /> Edit</Button>}</div>
            <Tabs defaultValue="overview">
              <TabsList><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="files">Files ({attachments.length})</TabsTrigger><TabsTrigger value="history">History</TabsTrigger></TabsList>
              <TabsContent value="overview" className="space-y-4 pt-4">
                <DL items={[["GSTIN", <span key="g" className="font-mono">{selected.gstin || "Unregistered"}</span>], ["PAN", <span key="p" className="font-mono">{selected.pan || "—"}</span>], ["Phone", selected.phone || "—"], ["Email", selected.email || "—"], ["Payment terms", `${selected.paymentTermsDays} days`], ["TDS section", selected.tdsSection || "—"]]} />
                <p className="text-sm text-muted">{[selected.line1, selected.city, selected.state, selected.pincode].filter(Boolean).join(", ")}</p>
                {selected.itemsSupplied && <p className="text-sm"><span className="text-xs text-muted">Supplies: </span>{selected.itemsSupplied}</p>}
                {canEdit && <label className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">Active<Switch checked={selected.isActive} aria-label="Vendor active" onCheckedChange={async (v) => { const r = await setMasterActive("vendor", selected.id, v); if (!r.ok) toast.error(r.error); router.refresh(); }} /></label>}
              </TabsContent>
              <TabsContent value="files" className="pt-4"><Attachments entity="Vendor" entityId={selected.id} items={attachments} canEdit={canEdit} /></TabsContent>
              <TabsContent value="history" className="pt-4"><HistoryList logs={logs} /></TabsContent>
            </Tabs>
          </div>
        )}
      />
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent title={editing === null || editing === "new" ? "New vendor" : `Edit ${editing.name}`} className="w-[min(100vw,560px)]">
          {editing !== null && <VendorForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? undefined : editing} onCancel={() => setEditing(null)} onSaved={(id) => { setEditing(null); select(id); router.refresh(); }} />}
        </SheetContent>
      </Dialog>
    </>
  );
}

function VendorForm({ initial, onSaved, onCancel }: { initial?: VendorRow; onSaved: (id: string) => void; onCancel: () => void }) {
  const { register, handleSubmit, formState, setError, setValue, getValues, clearErrors } = useForm<VendorInput>({
    resolver: zodResolver(vendorSchema) as never,
    defaultValues: initial ? { ...initial, rating: initial.rating ?? "" } : { name: "", gstin: "", pan: "", line1: "", city: "", stateCode: "", pincode: "", phone: "", email: "", tdsSection: "", paymentTermsDays: 30, rating: "", itemsSupplied: "" },
  });
  const [warnings, setWarnings] = React.useState<string[] | null>(null);
  const e = formState.errors;
  const save = async (v: VendorInput, confirmDuplicate = false) => {
    const r = await saveVendorAction({ ...v, id: initial?.id, confirmDuplicate });
    if (!r.ok) {
      if (r.warnings?.length) return setWarnings(r.warnings);
      for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as never, { message: m });
      return void toast.error(r.error);
    }
    toast.success(initial ? "Vendor updated" : "Vendor created");
    onSaved(r.data!.id);
  };
  const submit = handleSubmit((v) => save(v));
  const onGstin = () => {
    const raw = (getValues("gstin") ?? "").trim().toUpperCase();
    setValue("gstin", raw);
    if (!raw) return;
    const g = validateGstin(raw);
    if (!g.valid) return setError("gstin", { message: g.error });
    clearErrors("gstin");
    setValue("stateCode", g.stateCode);
    if (!getValues("pan")) setValue("pan", g.pan);
  };
  return (
    <form onSubmit={submit} onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") { ev.preventDefault(); void submit(); } }} className="flex h-full flex-col" noValidate>
      <div className="grid flex-1 grid-cols-2 content-start gap-3 overflow-y-auto p-4">
        {warnings && (
          <div role="alert" className="col-span-2 rounded-lg border border-accent bg-accent-soft p-3 text-sm">
            <p className="flex items-center gap-2 font-medium text-accent-text"><AlertTriangle className="size-4" /> Possible duplicate: {warnings.join(", ")}</p>
            <div className="mt-2 flex gap-2"><Button type="button" size="sm" variant="outline" onClick={() => setWarnings(null)}>Go back</Button><Button type="button" size="sm" variant="primary" onClick={handleSubmit((v) => save(v, true))}>Different vendor, save</Button></div>
          </div>
        )}
        <Field label="Vendor name" htmlFor="v-name" required error={e.name?.message} className="col-span-2"><Input id="v-name" autoFocus {...register("name")} /></Field>
        <Field label="GSTIN" htmlFor="v-gstin" error={e.gstin?.message}><Input id="v-gstin" className="font-mono uppercase" maxLength={15} {...register("gstin", { onBlur: onGstin })} /></Field>
        <Field label="PAN" htmlFor="v-pan" error={e.pan?.message}><Input id="v-pan" className="font-mono uppercase" {...register("pan")} /></Field>
        <Field label="Address" htmlFor="v-l1" className="col-span-2"><Input id="v-l1" {...register("line1")} /></Field>
        <Field label="City" htmlFor="v-city"><Input id="v-city" {...register("city")} /></Field>
        <Field label="State" htmlFor="v-state"><StateSelect id="v-state" {...register("stateCode")} /></Field>
        <Field label="Pincode" htmlFor="v-pin" error={e.pincode?.message}><Input id="v-pin" className="font-mono" maxLength={6} {...register("pincode")} /></Field>
        <Field label="Phone" htmlFor="v-phone"><Input id="v-phone" {...register("phone")} /></Field>
        <Field label="Email" htmlFor="v-email" error={e.email?.message}><Input id="v-email" type="email" {...register("email")} /></Field>
        <Field label="Payment terms (days)" htmlFor="v-terms"><Input id="v-terms" type="number" className="font-mono" {...register("paymentTermsDays")} /></Field>
        <Field label="TDS section" htmlFor="v-tds"><NativeSelect id="v-tds" {...register("tdsSection")}><option value="">None</option><option value="194C">194C · Contractors</option><option value="194J">194J · Professional / technical</option><option value="194Q">194Q · Purchase of goods</option><option value="194I">194I · Rent</option></NativeSelect></Field>
        <Field label="Rating" htmlFor="v-rating"><NativeSelect id="v-rating" {...register("rating")}><option value="">Not rated</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} ★</option>)}</NativeSelect></Field>
        <Field label="Items supplied" htmlFor="v-items" className="col-span-2"><Textarea id="v-items" rows={2} {...register("itemsSupplied")} /></Field>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
        <span className="mr-auto text-xs text-subtle">Ctrl+S to save</span>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={formState.isSubmitting}>{formState.isSubmitting && <Loader2 className="animate-spin" />} {initial ? "Save changes" : "Create vendor"}</Button>
      </div>
    </form>
  );
}
