import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadSiteReport, loadSiteReports } from "@/server/queries/serve";
import { SiteReportList } from "@/components/serve/site-report-view";

export const metadata: Metadata = { title: "Site reports" };

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const me = await requirePagePermission("serve.site-report", "view");
  const { id } = await searchParams;
  const [rows, preview] = await Promise.all([loadSiteReports(me), id ? loadSiteReport(me, id) : null]);
  return <SiteReportList rows={rows} preview={preview} />;
}
