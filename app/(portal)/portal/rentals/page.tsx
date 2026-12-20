import type { Metadata } from "next";
import { requirePortalUser } from "@/server/session";
import { portalRentals } from "@/server/queries/portal";
import { formatDate } from "@/lib/format";
import { CONTRACT_STATUS_LABEL, CONTRACT_LINE_LABEL } from "@/lib/rent-serve";
import { StatusPill } from "@/components/ui/badge";
import { Card, Empty, PortalTitle } from "@/components/portal/portal-ui";

export const metadata: Metadata = { title: "Rentals" };

export default async function Page() {
  const p = await requirePortalUser();
  const rows = await portalRentals(p);
  return (
    <>
      <PortalTitle title="Rentals" sub="Machines hired from us, where they are and until when. To extend a hire, call or write to us before the end date." />
      {rows.length === 0 ? <Empty>No rental contracts yet.</Empty> : (
        <div className="space-y-3">{rows.map((c) => (
          <Card key={c.id}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold">{c.docNo}</span><StatusPill status={CONTRACT_STATUS_LABEL[c.status] ?? c.status} />
              <span className="text-sm text-muted">{formatDate(c.startDate)} – {formatDate(c.currentEndDate)}{c.site ? ` · ${c.site}` : ""}</span>
            </div>
            <ul className="divide-y divide-border text-sm">{c.machines.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 py-1.5"><span>{m.name}</span><span className="font-mono text-xs text-muted">{m.serialNo}</span><span className="ml-auto text-xs text-muted">{m.dispatchedAt ? `sent ${formatDate(m.dispatchedAt)}` : ""}{m.returnedAt ? ` · returned ${formatDate(m.returnedAt)}` : ""}</span><StatusPill status={CONTRACT_LINE_LABEL[m.status] ?? m.status} /></li>
            ))}</ul>
          </Card>
        ))}</div>
      )}
    </>
  );
}
