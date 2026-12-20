import type { Metadata } from "next";
import { requirePortalUser } from "@/server/session";
import { portalCertificates } from "@/server/queries/portal";
import { formatDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, Empty, PdfLink, PortalTitle } from "@/components/portal/portal-ui";

export const metadata: Metadata = { title: "Certificates" };

export default async function Page() {
  const p = await requirePortalUser();
  const c = await portalCertificates(p);
  const verdict = (v: string | null) => v ? <Badge tone={v === "FAIL" ? "danger" : v === "WARN" ? "attention" : "success"}>{v === "PASS" ? "Pass" : v === "FAIL" ? "Fail" : "Watch"}</Badge> : null;
  return (
    <>
      <PortalTitle title="Certificates & reports" sub="Factory test certificates for machines you bought, oil test reports and service reports." />
      <div className="space-y-4">
        <Card title="Factory test certificates">
          {c.testCerts.length === 0 ? <Empty>None yet.</Empty> : <ul className="divide-y divide-border text-sm">{c.testCerts.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-2 py-1.5"><span className="font-mono text-xs">{t.docNo}</span><span>{t.modelName}</span><span className="font-mono text-xs text-muted">{t.serialNo}</span><span className="text-xs text-muted">{formatDate(t.testDate)}</span>{verdict(t.result)}<span className="ml-auto"><PdfLink kind="tc" id={t.id} label={t.docNo} /></span></li>)}</ul>}
        </Card>
        <Card title="Oil test reports">
          {c.labReports.length === 0 ? <Empty>None yet.</Empty> : <ul className="divide-y divide-border text-sm">{c.labReports.map((l) => <li key={l.id} className="flex flex-wrap items-center gap-2 py-1.5"><span className="font-mono text-xs">{l.docNo}</span><span className="text-xs text-muted">sample {l.sampleNo} · {formatDate(l.docDate)}</span>{verdict(l.verdict)}<span className="ml-auto"><PdfLink kind="lab" id={l.id} label={l.docNo} /></span></li>)}</ul>}
        </Card>
        <Card title="Service reports">
          {c.siteReports.length === 0 ? <Empty>None yet.</Empty> : <ul className="divide-y divide-border text-sm">{c.siteReports.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-2 py-1.5"><span className="font-mono text-xs">{s.docNo}</span><span className="text-xs text-muted">call {s.callNo} · {formatDate(s.completedAt)}</span><span className="max-w-md truncate">{s.workDone}</span><span className="ml-auto"><PdfLink kind="site" id={s.id} label={s.docNo} /></span></li>)}</ul>}
        </Card>
      </div>
    </>
  );
}
