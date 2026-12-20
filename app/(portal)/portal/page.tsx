import Link from "next/link";
import { requirePortalUser } from "@/server/session";
import { portalHome, portalDocs, portalCalls } from "@/server/queries/portal";
import { formatDate, formatINR } from "@/lib/format";
import { StatusPill } from "@/components/ui/badge";
import { Card, PortalTitle, PdfLink } from "@/components/portal/portal-ui";
import { CALL_STATUS_LABEL } from "@/lib/rent-serve";

export default async function PortalHome() {
  const p = await requirePortalUser();
  const [h, invoices, calls] = await Promise.all([portalHome(p), portalDocs(p, ["TI"]), portalCalls(p)]);
  const unpaid = invoices.filter((i) => i.balance > 0).slice(0, 5);
  const openCalls = calls.filter((c) => !["CLOSED", "CANCELLED"].includes(c.status)).slice(0, 5);
  const tiles: [string, string, string, boolean?][] = [
    ["Outstanding", formatINR(h.outstanding, 0), "/portal/documents?tab=invoices"],
    ["Overdue", formatINR(h.overdue, 0), "/portal/documents?tab=invoices", h.overdue > 0],
    ["Machines on hire", String(h.activeRentals), "/portal/rentals"],
    ["Open service calls", String(h.openCalls), "/portal/service"],
    ["Quotes awaiting you", String(h.quotesAwaiting), "/portal/documents"],
  ];
  return (
    <>
      <PortalTitle title={`Welcome, ${p.name}`} sub="Your quotes, invoices, rentals, service calls and certificates in one place." action={<Link href="/portal/service?new=1" className="inline-flex h-9 items-center rounded-md bg-accent px-3 text-sm font-medium text-accent-foreground hover:bg-accent-hover">Raise a service call</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(([l, v, href, danger]) => (
          <Link key={l} href={href} className="rounded-lg border border-border bg-surface p-3 hover:bg-surface-2">
            <p className="text-xs text-muted">{l}</p><p className={`num mt-1 font-mono text-lg font-semibold ${danger ? "text-danger" : ""}`}>{v}</p>
          </Link>
        ))}
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Invoices to pay">
          {unpaid.length === 0 ? <p className="text-sm text-muted">Nothing due. Thank you!</p> : (
            <ul className="divide-y divide-border text-sm">{unpaid.map((i) => (
              <li key={i.id} className="flex items-center gap-2 py-1.5"><span className="font-mono text-xs">{i.docNo}</span><span className={`text-xs ${i.overdue ? "text-danger" : "text-muted"}`}>{i.dueDate ? `due ${formatDate(i.dueDate)}` : ""}</span><span className="ml-auto font-mono text-xs">{formatINR(i.balance, 0)}</span><PdfLink kind="doc" id={i.id} label={i.docNo} /></li>
            ))}</ul>
          )}
        </Card>
        <Card title="Open service calls">
          {openCalls.length === 0 ? <p className="text-sm text-muted">No open calls.</p> : (
            <ul className="divide-y divide-border text-sm">{openCalls.map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-1.5"><span className="font-mono text-xs">{c.docNo}</span><span className="truncate">{c.description}</span><span className="ml-auto"><StatusPill status={CALL_STATUS_LABEL[c.status] ?? c.status} /></span></li>
            ))}</ul>
          )}
        </Card>
      </div>
    </>
  );
}
