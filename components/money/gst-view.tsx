"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { AlertTriangle, FileJson, FileSpreadsheet } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { formatDate, formatINR, formatIndianNumber } from "@/lib/format";
import { GST_STATES } from "@/lib/gstin";
import type { gstReturns } from "@/server/queries/money";

type G = Awaited<ReturnType<typeof gstReturns>>;
const m = (v: string | number) => formatIndianNumber(String(v), 2);

function Table({ head, rows, right = [], empty = "Nothing in this period." }: { head: string[]; rows: React.ReactNode[][]; right?: number[]; empty?: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <thead className="bg-surface-2 text-left text-xs text-muted"><tr>{head.map((h, i) => <th key={h} className={`px-3 py-2 font-medium ${right.includes(i) ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className={`px-3 py-1.5 ${right.includes(j) ? "text-right font-mono" : ""}`}>{c}</td>)}</tr>)}
          {rows.length === 0 && <tr><td colSpan={head.length} className="px-3 py-6 text-center text-muted">{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
const pos = (c: string) => `${c} ${GST_STATES[c] ?? ""}`;

export function GstView({ data: g, periods }: { data: G; periods: { value: string; label: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const b3 = g.gstr3b;
  const r1 = g.gstr1;
  return (
    <>
      <PageHeader title="GST reports" description="GSTR-1 and GSTR-3B data from posted invoices, credit notes and purchase bills, with TDS. Check here, then export for your GST practitioner or the offline tool."
        actions={<div className="flex gap-2">
          <Button variant="outline" asChild><a href={`/api/money/gst?period=${g.period}&format=xlsx`}><FileSpreadsheet /> Excel</a></Button>
          <Button variant="outline" asChild><a href={`/api/money/gst?period=${g.period}&format=json`}><FileJson /> GSTR-1 JSON</a></Button>
        </div>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <NativeSelect aria-label="Return period" className="w-48" value={g.period} onChange={(e) => router.push(`${pathname}?period=${e.target.value}`)}>{periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</NativeSelect>
        <span className="text-sm text-muted">{formatDate(g.from)} – {formatDate(g.to)} · {g.counts.invoices} invoices · {g.counts.creditNotes} credit notes · {g.counts.bills} purchase bills</span>
      </div>
      {g.pendingIrn.length > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <span>{g.pendingIrn.length} document(s) still without an IRN: {g.pendingIrn.map((d, i) => <React.Fragment key={d.id}>{i > 0 && ", "}<Link className="font-mono text-info hover:underline" href={`/money/invoices/${d.id}`}>{d.docNo}</Link></React.Fragment>)}. Generate them before filing.</span>
        </div>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Outward taxable value" value={formatINR(b3.outward.taxable)} />
        <Card label="Output tax" value={formatINR(b3.outward.total)} note={`IGST ${m(b3.outward.igst)} · CGST ${m(b3.outward.cgst)} · SGST ${m(b3.outward.sgst)}`} />
        <Card label="Input tax credit" value={formatINR(b3.itc.total)} note={`IGST ${m(b3.itc.igst)} · CGST ${m(b3.itc.cgst)} · SGST ${m(b3.itc.sgst)}`} />
        <Card label="Payable in cash" value={formatINR(b3.cashPayable.total)} note={Number(b3.creditCarriedForward.total) > 0 ? `Credit carried forward ${formatINR(b3.creditCarriedForward.total)}` : undefined} strong />
      </div>

      <Tabs defaultValue="3b">
        <TabsList>
          <TabsTrigger value="3b">GSTR-3B</TabsTrigger>
          <TabsTrigger value="b2b">B2B ({r1.b2b.length})</TabsTrigger>
          <TabsTrigger value="b2c">B2C ({r1.b2cl.length + r1.b2cs.length})</TabsTrigger>
          <TabsTrigger value="cdn">Credit notes ({r1.cdnr.length + r1.cdnur.length})</TabsTrigger>
          <TabsTrigger value="hsn">HSN ({r1.hsn.length})</TabsTrigger>
          <TabsTrigger value="docs">Documents</TabsTrigger>
          <TabsTrigger value="tds">TDS</TabsTrigger>
        </TabsList>
        <TabsContent value="3b" className="pt-4">
          <Table head={["Section", "Taxable value", "IGST", "CGST", "SGST", "Total tax"]} right={[1, 2, 3, 4, 5]} rows={[
            ["3.1(a) Outward taxable supplies (net of credit notes)", m(b3.outward.taxable), m(b3.outward.igst), m(b3.outward.cgst), m(b3.outward.sgst), m(b3.outward.total)],
            ["4(A)(5) Eligible ITC — all other", "", m(b3.itc.igst), m(b3.itc.cgst), m(b3.itc.sgst), m(b3.itc.total)],
            [<b key="p">Tax payable in cash after set-off</b>, "", m(b3.cashPayable.igst), m(b3.cashPayable.cgst), m(b3.cashPayable.sgst), <b key="t">{m(b3.cashPayable.total)}</b>],
            ["Credit carried forward", "", m(b3.creditCarriedForward.igst), m(b3.creditCarriedForward.cgst), m(b3.creditCarriedForward.sgst), m(b3.creditCarriedForward.total)],
          ]} />
          <p className="mt-2 text-xs text-muted">Set-off: IGST credit against IGST, then CGST and SGST; CGST and SGST credit against their own head, then IGST. ITC is taken from approved purchase bills with a GSTIN in this month.</p>
        </TabsContent>
        <TabsContent value="b2b" className="pt-4">
          <Table head={["GSTIN", "Receiver", "Invoice", "Date", "Place of supply", "Rate", "Taxable", "IGST", "CGST", "SGST", "Invoice value"]} right={[5, 6, 7, 8, 9, 10]}
            rows={r1.b2b.flatMap((b) => b.rates.map((x, i) => [<span key="g" className="font-mono text-xs">{b.gstin}</span>, b.name, <span key="n" className="font-mono text-xs">{b.docNo}</span>, formatDate(b.docDate), pos(b.pos), `${x.rate}%`, m(x.taxable), m(x.igst), m(x.cgst), m(x.sgst), i === 0 ? m(b.value) : ""]))} />
        </TabsContent>
        <TabsContent value="b2c" className="space-y-4 pt-4">
          <h3 className="text-sm font-semibold">B2C large (inter-state, unregistered, over ₹1 lakh)</h3>
          <Table head={["Invoice", "Date", "Place of supply", "Rate", "Taxable", "IGST", "Invoice value"]} right={[3, 4, 5, 6]} rows={r1.b2cl.flatMap((b) => b.rates.map((x, i) => [<span key="n" className="font-mono text-xs">{b.docNo}</span>, formatDate(b.docDate), pos(b.pos), `${x.rate}%`, m(x.taxable), m(x.igst), i === 0 ? m(b.value) : ""]))} />
          <h3 className="text-sm font-semibold">B2C small (summary by state and rate)</h3>
          <Table head={["Type", "Place of supply", "Rate", "Taxable", "IGST", "CGST", "SGST"]} right={[2, 3, 4, 5, 6]} rows={r1.b2cs.map((b) => [b.supplyType === "INTER" ? "Inter-state" : "Intra-state", pos(b.pos), `${b.rate}%`, m(b.taxable), m(b.igst), m(b.cgst), m(b.sgst)])} />
        </TabsContent>
        <TabsContent value="cdn" className="space-y-4 pt-4">
          <h3 className="text-sm font-semibold">To registered customers (CDNR)</h3>
          <Table head={["GSTIN", "Receiver", "Note", "Date", "Original invoice", "Rate", "Taxable", "Tax", "Note value"]} right={[5, 6, 7, 8]} rows={r1.cdnr.flatMap((c) => c.rates.map((x, i) => [<span key="g" className="font-mono text-xs">{c.gstin}</span>, c.name, <span key="n" className="font-mono text-xs">{c.noteNo}</span>, formatDate(c.noteDate), c.originalNo ? `${c.originalNo}${c.originalDate ? ` · ${formatDate(c.originalDate)}` : ""}` : "—", `${x.rate}%`, m(x.taxable), m(Number(x.igst) + Number(x.cgst) + Number(x.sgst)), i === 0 ? m(c.value) : ""]))} />
          <h3 className="text-sm font-semibold">To unregistered customers (CDNUR)</h3>
          <Table head={["Note", "Date", "Place of supply", "Rate", "Taxable", "Tax", "Note value"]} right={[3, 4, 5, 6]} rows={r1.cdnur.flatMap((c) => c.rates.map((x, i) => [<span key="n" className="font-mono text-xs">{c.noteNo}</span>, formatDate(c.noteDate), pos(c.pos), `${x.rate}%`, m(x.taxable), m(Number(x.igst) + Number(x.cgst) + Number(x.sgst)), i === 0 ? m(c.value) : ""]))} />
        </TabsContent>
        <TabsContent value="hsn" className="pt-4">
          <Table head={["HSN / SAC", "Description", "UQC", "Rate", "Quantity", "Taxable", "IGST", "CGST", "SGST"]} right={[3, 4, 5, 6, 7, 8]}
            rows={[...r1.hsn.map((h) => [<span key="h" className="font-mono text-xs">{h.hsn}</span>, h.description, h.uqc, `${h.rate}%`, formatIndianNumber(h.qty, Number(h.qty) % 1 ? 3 : 0), m(h.taxable), m(h.igst), m(h.cgst), m(h.sgst)]),
              ...(r1.hsn.length ? [[<b key="t">Total</b>, "", "", "", "", <b key="a">{m(r1.totals.hsn.taxable ?? "0")}</b>, m(r1.totals.hsn.igst ?? "0"), m(r1.totals.hsn.cgst ?? "0"), m(r1.totals.hsn.sgst ?? "0")]] : [])]} />
          <p className="mt-2 text-xs text-muted">Credit notes reduce the HSN totals. Service lines carry their SAC code.</p>
        </TabsContent>
        <TabsContent value="docs" className="pt-4">
          <Table head={["Nature of document", "From", "To", "Total issued"]} right={[3]} rows={r1.docSummary.map((d) => [d.nature, <span key="f" className="font-mono text-xs">{d.from ?? "—"}</span>, <span key="t" className="font-mono text-xs">{d.to ?? "—"}</span>, d.total])} />
        </TabsContent>
        <TabsContent value="tds" className="space-y-4 pt-4">
          <h3 className="text-sm font-semibold">TDS deducted on vendor bills (pay by the 7th; file 26Q quarterly)</h3>
          <Table head={["Section", "Bills", "Base", "TDS"]} right={[1, 2, 3]} rows={g.tds.bySection.map((s) => [s.section, s.count, m(s.base), m(s.tds)])} />
          <Table head={["Bill", "Vendor", "PAN", "Section", "Rate", "Date", "Base", "TDS"]} right={[4, 6, 7]} rows={g.tds.deducted.map((t) => [<span key="n" className="font-mono text-xs">{t.docNo}</span>, t.vendorName, <span key="p" className="font-mono text-xs">{t.pan ?? <span className="text-danger">missing</span>}</span>, t.section ?? "—", `${t.rate}%`, formatDate(t.date), m(t.base), m(t.tds)])} />
          <h3 className="text-sm font-semibold">TDS deducted by customers (check against Form 26AS)</h3>
          <Table head={["Receipt", "Date", "Customer", "Received", "TDS"]} right={[3, 4]} rows={g.tds.receivedFromCustomers.map((t) => [<span key="n" className="font-mono text-xs">{t.docNo}</span>, formatDate(t.date), t.customerName, m(t.amount), m(t.tds)])} />
        </TabsContent>
      </Tabs>
    </>
  );
}

function Card({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return <div className="rounded-lg border border-border bg-surface p-3"><p className="text-xs text-muted">{label}</p><p className={`font-mono text-lg ${strong ? "font-bold" : "font-semibold"}`}>{value}</p>{note && <p className="text-xs text-muted">{note}</p>}</div>;
}
