"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Hash, Loader2, Pencil } from "lucide-react";
import type { z } from "zod";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { DocNo } from "@/components/ui/misc";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDocNo } from "@/lib/number-series";
import { numberSeriesSchema } from "@/lib/schemas/settings";
import { updateNumberSeries } from "@/server/actions/settings";

type Row = { id: string; docType: string; label: string; prefix: string; pattern: string; padding: number; lastValue: number; fyCode: string; branchCode: string | null; next: string };

export function NumberSeriesView({ rows, fyCode, canEdit }: { rows: Row[]; fyCode: string; canEdit: boolean }) {
  const [editing, setEditing] = React.useState<Row | null>(null);
  const columns = React.useMemo<ColumnDef<Row, unknown>[]>(() => [
    { accessorKey: "label", header: "Document" },
    { accessorKey: "docType", header: "Type", size: 90, cell: ({ getValue }) => <DocNo>{String(getValue())}</DocNo> },
    { accessorKey: "pattern", header: "Pattern", cell: ({ getValue }) => <DocNo className="text-muted">{String(getValue())}</DocNo> },
    { accessorKey: "lastValue", header: "Issued", size: 90, meta: { align: "right" }, cell: ({ getValue }) => <DocNo>{String(getValue())}</DocNo> },
    { accessorKey: "next", header: "Next number", size: 190, cell: ({ getValue }) => <DocNo className="font-semibold text-accent-text">{String(getValue())}</DocNo> },
    ...(canEdit ? [{ id: "edit", header: "", size: 60, enableHiding: false, cell: ({ row }: { row: { original: Row } }) => <Button variant="ghost" size="icon-sm" aria-label={`Edit ${row.original.label} series`} onClick={(e) => { e.stopPropagation(); setEditing(row.original); }}><Pencil /></Button> } as ColumnDef<Row, unknown>] : []),
  ], [canEdit]);

  return (
    <>
      <PageHeader title="Number series" description={`Document numbering for FY ${fyCode}. One counter per document type, financial year and branch; it resets with each new FY.`} />
      <DataTable data={rows} columns={columns} getRowId={(r) => r.id} exportFileName={`number-series-${fyCode}`} emptyState={<EmptyState icon={Hash} title="No series for this FY" description="Series are created automatically when a financial year is opened." />} />
      {editing && <EditDialog row={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

type Values = z.input<typeof numberSeriesSchema>;

function EditDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const { register, handleSubmit, control, formState, setError } = useForm<Values>({
    resolver: zodResolver(numberSeriesSchema),
    defaultValues: { id: row.id, prefix: row.prefix, pattern: row.pattern, padding: row.padding, lastValue: row.lastValue },
  });
  const [prefix, pattern, padding, lastValue] = useWatch({ control, name: ["prefix", "pattern", "padding", "lastValue"] });
  let preview = "";
  try {
    preview = formatDocNo(String(pattern), { prefix: String(prefix), fy: row.fyCode, branch: row.branchCode, seq: Number(lastValue) + 1, padding: Number(padding) || 4 });
  } catch {
    preview = "—";
  }
  const e = formState.errors;
  const submit = handleSubmit(async (v) => {
    const r = await updateNumberSeries(v);
    if (!r.ok) {
      for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as keyof Values, { message: m });
      toast.error(r.error);
      return;
    }
    toast.success(`${row.label} series saved`);
    onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`${row.label} series`} description={`FY ${row.fyCode}. Tokens: {PREFIX} {FY} {BRANCH} {SEQ}`}>
        <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
          <Field label="Prefix" htmlFor="ns-prefix" error={e.prefix?.message}><Input id="ns-prefix" className="font-mono uppercase" {...register("prefix")} /></Field>
          <Field label="Digits" htmlFor="ns-pad" error={e.padding?.message}><Input id="ns-pad" type="number" min={1} max={8} className="font-mono" {...register("padding")} /></Field>
          <Field label="Pattern" htmlFor="ns-pattern" error={e.pattern?.message} className="col-span-2"><Input id="ns-pattern" className="font-mono" {...register("pattern")} /></Field>
          <Field label="Last issued" htmlFor="ns-last" error={e.lastValue?.message} hint="Can only move forward." className="col-span-2"><Input id="ns-last" type="number" min={row.lastValue} className="font-mono" {...register("lastValue")} /></Field>
          <div className="col-span-2 rounded-md bg-surface-2 px-3 py-2 text-sm">Next number: <DocNo className="font-semibold text-accent-text">{preview}</DocNo></div>
          <div className="col-span-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={formState.isSubmitting}>{formState.isSubmitting && <Loader2 className="animate-spin" />} Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
