import type { Metadata } from "next";
import Link from "next/link";
import { requirePortalUser } from "@/server/session";
import { portalDocs, portalReceipts, portalOpeningBills } from "@/server/queries/portal";
import { formatDate, formatINR } from "@/lib/format";
import { statusLabel } from "@/lib/doc-status";
import { StatusPill, Badge } from "@/components/ui/badge";
import { Card, Empty, PdfLink, PortalTitle } from "@/components/portal/portal-ui";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Quotes & invoices" };
const LABEL: Record<string, string> = { QTN: "Quotation", PI: "Proforma", SO: "Order", TI: "Invoice", CN: "Credit note" };
const TABS = [{ key: "quotes", label: "Quotes & orders" }, { key: "invoices", label: "Invoices" }, { key: "payments", label: "Payments" }];

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const p = await requirePortalUser();
  const tab = (await searchParams).tab ?? "quotes";
  const [quotes, invoices, receipts, opening] = await Promise.all([portalDocs(p, ["QTN", "PI", "SO"]), portalDocs(p, ["TI", "CN"]), portalReceipts(p), portalOpeningBills(p)]);
  return (
    <>
      <PortalTitle title="Quotes & invoices" sub="Download any document as a PDF. Payments you made are listed under Payments." />
      <nav className="mb-3 flex gap-1" aria-label="Document type">
        {TABS.map((t) => <Link key={t.key} href={`/portal/documents?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-sm", tab === t.key ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted")}>{t.label}</Link>)}
      </nav>
      {tab === "quotes" && (quotes.length === 0 ? <Empty>No quotes or orders yet.</Empty> : (
        <Card><table className="w-full text-sm">
          <thead className="text-xs text-muted"><tr className="border-b border-border"><th scope="col" className="py-1.5 text-left font-medium">Document</th><th scope="col" className="py-1.5 text-left font-medium">Date</th><th scope="col" className="py-1.5 text-left font-medium">Subject</th><th scope="col" className="py-1.5 text-right font-medium">Value</th><th scope="col" className="py-1.5 pl-3 text-left font-medium">Status</th><th /></tr></thead>
          <tbody>{quotes.map((d) => (
            <tr key={d.id} className="border-b border-border">
              <td className="py-1.5"><span className="text-xs text-muted">{LABEL[d.docType]}</span> <span className="font-mono text-xs">{d.docNo}{d.revision ? `-R${d.revision}` : ""}</span></td>
              <td className="py-1.5 font-mono text-xs">{formatDate(d.docDate)}</td>
              <td className="max-w-64 truncate py-1.5">{d.subject ?? ""}{d.docType === "QTN" && d.validUntil && <span className="text-xs text-muted"> · valid to {formatDate(d.validUntil)}</span>}</td>
              <td className="py-1.5 text-right font-mono text-xs">{formatINR(d.grandTotal, 0)}</td>
              <td className="py-1.5 pl-3"><StatusPill status={statusLabel(d.docType, d.status)} /></td>
              <td className="py-1.5 text-right"><PdfLink kind="doc" id={d.id} label={d.docNo} /></td>
            </tr>
          ))}</tbody>
        </table></Card>
      ))}
      {tab === "invoices" && (
        <div className="space-y-4">
          {invoices.length === 0 && opening.length === 0 ? <Empty>No invoices yet.</Empty> : (
            <Card><table className="w-full text-sm">
              <thead className="text-xs text-muted"><tr className="border-b border-border"><th scope="col" className="py-1.5 text-left font-medium">Invoice</th><th scope="col" className="py-1.5 text-left font-medium">Date</th><th scope="col" className="py-1.5 text-left font-medium">Due</th><th scope="col" className="py-1.5 text-right font-medium">Amount</th><th scope="col" className="py-1.5 text-right font-medium">Balance</th><th /></tr></thead>
              <tbody>
                {opening.map((b) => <tr key={b.id} className="border-b border-border"><td className="py-1.5 font-mono text-xs">{b.billNo} <Badge>earlier</Badge></td><td className="py-1.5 font-mono text-xs">{formatDate(b.billDate)}</td><td className="py-1.5 font-mono text-xs">{formatDate(b.dueDate)}</td><td className="py-1.5 text-right font-mono text-xs">{formatINR(b.amount, 0)}</td><td className="py-1.5 text-right font-mono text-xs">{formatINR(b.balance, 0)}</td><td /></tr>)}
                {invoices.map((d) => (
                  <tr key={d.id} className="border-b border-border">
                    <td className="py-1.5"><span className="font-mono text-xs">{d.docNo}</span>{d.docType === "CN" && <span className="ml-1 text-xs text-muted">credit note</span>}</td>
                    <td className="py-1.5 font-mono text-xs">{formatDate(d.docDate)}</td>
                    <td className={cn("py-1.5 font-mono text-xs", d.overdue && "text-danger")}>{d.dueDate ? formatDate(d.dueDate) : "—"}</td>
                    <td className="py-1.5 text-right font-mono text-xs">{d.docType === "CN" ? "−" : ""}{formatINR(d.grandTotal, 0)}</td>
                    <td className="py-1.5 text-right font-mono text-xs">{d.docType === "TI" ? (d.balance > 0 ? formatINR(d.balance, 0) : <span className="text-success">Paid</span>) : ""}</td>
                    <td className="py-1.5 text-right"><PdfLink kind="doc" id={d.id} label={d.docNo} /></td>
                  </tr>
                ))}
              </tbody>
            </table></Card>
          )}
        </div>
      )}
      {tab === "payments" && (receipts.length === 0 ? <Empty>No payments recorded yet.</Empty> : (
        <Card><table className="w-full text-sm">
          <thead className="text-xs text-muted"><tr className="border-b border-border"><th scope="col" className="py-1.5 text-left font-medium">Receipt</th><th scope="col" className="py-1.5 text-left font-medium">Date</th><th scope="col" className="py-1.5 text-left font-medium">Mode</th><th scope="col" className="py-1.5 text-right font-medium">Amount</th><th scope="col" className="py-1.5 text-right font-medium">TDS</th></tr></thead>
          <tbody>{receipts.map((r) => <tr key={r.id} className="border-b border-border"><td className="py-1.5 font-mono text-xs">{r.docNo}</td><td className="py-1.5 font-mono text-xs">{formatDate(r.date)}</td><td className="py-1.5 text-xs">{r.mode}{r.reference ? ` · ${r.reference}` : ""}</td><td className="py-1.5 text-right font-mono text-xs">{formatINR(r.amount, 0)}</td><td className="py-1.5 text-right font-mono text-xs">{r.tdsAmount ? formatINR(r.tdsAmount, 0) : ""}</td></tr>)}</tbody>
        </table></Card>
      ))}
    </>
  );
}
