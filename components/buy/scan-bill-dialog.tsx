"use client";
import * as React from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { ScanLine, Sparkles, Upload, AlertTriangle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { scanBillAction, createBillFromScan } from "@/server/actions/ai";
import type { BillProposal } from "@/server/ai/jobs";
import { formatINR } from "@/lib/format";

type Line = BillProposal["lines"][number];

/** Upload a vendor bill → AI reads it → review → save as a DRAFT purchase bill. Never posts. */
export function ScanBillDialog({ vendors }: { vendors: ComboOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [proposal, setProposal] = React.useState<BillProposal | null>(null);
  const [vendorId, setVendorId] = React.useState<string | null>(null);
  const [invoiceNo, setInvoiceNo] = React.useState("");
  const [invoiceDate, setInvoiceDate] = React.useState("");
  const [lines, setLines] = React.useState<Line[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (params.get("scan") === "1") setOpen(true);
  }, [params]);

  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (!o) {
      setProposal(null); setErrors({});
      if (params.get("scan")) router.replace(pathname);
    }
  };

  async function upload(file: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const r = await scanBillAction(fd);
      if (!r.ok) { toast.error(r.error); return; }
      const p = r.data!;
      setProposal(p);
      setVendorId(p.vendor?.id ?? null);
      setInvoiceNo(p.extraction.invoiceNo ?? "");
      setInvoiceDate(p.extraction.invoiceDate ?? "");
      setLines(p.lines);
    } finally { setBusy(false); }
  }

  async function save() {
    if (!proposal) return;
    setBusy(true); setErrors({});
    try {
      const r = await createBillFromScan({
        vendorId: vendorId ?? "", invoiceNo, invoiceDate: invoiceDate || null,
        lines: lines.map(({ itemLabel: _l, ...l }) => l),
        scanKey: proposal.scanKey, fileName: proposal.fileName, contentType: proposal.contentType, sizeBytes: proposal.sizeBytes,
        warnings: proposal.warnings.slice(0, 30),
      });
      if (!r.ok) { setErrors(r.fieldErrors ?? {}); toast.error(r.error); return; }
      toast.success(`Draft bill ${r.data!.docNo} created. Check it before you post.`);
      setOpen(false);
      router.push(r.data!.href);
    } finally { setBusy(false); }
  }

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0) * (1 + (Number(l.taxRatePct) || 0) / 100), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="scan-bill"><ScanLine /> Scan bill</Button>
      <DialogContent
        title="Scan a vendor bill"
        description="The assistant reads the bill and fills in a draft purchase bill. Nothing is posted: you check it, then post it yourself."
        className="w-[min(96vw,860px)]"
      >
        {!proposal ? (
          <div className="space-y-3">
            <button
              type="button" disabled={busy}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void upload(f); }}
              className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong bg-surface-2 px-4 py-10 text-sm text-muted hover:bg-surface-3 disabled:opacity-60"
            >
              <Upload className="size-6" aria-hidden />
              {busy ? "Reading the bill…" : "Drop the bill here, or click to choose a file"}
              <span className="text-xs text-subtle">PDF, JPG, PNG or WebP · up to 10 MB</span>
            </button>
            <input
              ref={fileRef} type="file" className="sr-only" data-testid="scan-file" aria-label="Bill file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }}
            />
          </div>
        ) : (
          <div className="space-y-4" data-testid="scan-review">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone="info"><Sparkles className="size-3" /> AI-read · {proposal.provider === "claude" ? "Claude" : "offline reader"}</Badge>
              <span className="truncate">{proposal.fileName}</span>
              {proposal.extraction.vendorName && <span>· bill says “{proposal.extraction.vendorName}”{proposal.extraction.vendorGstin ? ` (${proposal.extraction.vendorGstin})` : ""}</span>}
            </div>
            {proposal.warnings.length > 0 && (
              <ul className="space-y-1 rounded-md border border-attention/40 bg-attention/10 p-3 text-sm" data-testid="scan-warnings">
                {proposal.warnings.map((w, i) => <li key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-attention" aria-hidden />{w}</li>)}
              </ul>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Vendor" required error={errors.vendorId}>
                <Combobox value={vendorId} onChange={setVendorId} options={vendors} placeholder="Pick the vendor" aria-label="Vendor" invalid={!!errors.vendorId} />
              </Field>
              <Field label="Vendor invoice no." htmlFor="sb-inv" required error={errors.invoiceNo}>
                <Input id="sb-inv" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
              </Field>
              <Field label="Invoice date" htmlFor="sb-date">
                <Input id="sb-date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
              </Field>
            </div>
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted">
                  <tr><th className="px-2 py-1.5">Description</th><th className="w-24 px-2">HSN/SAC</th><th className="w-20 px-2">Qty</th><th className="w-16 px-2">UOM</th><th className="w-28 px-2">Rate</th><th className="w-16 px-2">GST %</th><th className="w-8" /></tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-t border-border align-top">
                      <td className="px-2 py-1.5">
                        <Input aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                        <div className="mt-1 text-xs text-subtle">{l.itemLabel ? `Matched item: ${l.itemLabel}` : "No item matched: booked as a service/expense line"}</div>
                      </td>
                      <td className="px-2 py-1.5"><Input aria-label={`Line ${i + 1} HSN`} value={l.hsnSac} onChange={(e) => setLine(i, { hsnSac: e.target.value })} className="font-mono" /></td>
                      <td className="px-2 py-1.5"><Input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} className="text-right font-mono" /></td>
                      <td className="px-2 py-1.5 pt-3 font-mono text-xs">{l.uomCode}</td>
                      <td className="px-2 py-1.5"><Input aria-label={`Line ${i + 1} rate`} inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} className="text-right font-mono" /></td>
                      <td className="px-2 py-1.5"><Input aria-label={`Line ${i + 1} GST`} inputMode="decimal" value={l.taxRatePct} onChange={(e) => setLine(i, { taxRatePct: e.target.value })} className="text-right font-mono" /></td>
                      <td className="px-1 py-1.5"><Button variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 /></Button></td>
                    </tr>
                  ))}
                  {!lines.length && <tr><td colSpan={7} className="px-2 py-6 text-center text-muted">No lines could be read. Close this and enter the bill by hand.</td></tr>}
                </tbody>
              </table>
            </div>
            {errors.lines && <p className="text-sm text-danger">{errors.lines}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-muted">
                Total with GST about <span className="font-mono text-ink">{formatINR(total)}</span>
                {proposal.extraction.grandTotal != null && <> · bill says <span className="font-mono">{formatINR(proposal.extraction.grandTotal)}</span></>}
              </span>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setProposal(null)} disabled={busy}>Scan another</Button>
                <Button variant="primary" onClick={save} disabled={busy || !lines.length} data-testid="scan-create">{busy ? "Saving…" : "Create draft bill"}</Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
