import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { tallyExportData } from "@/server/queries/tally";
import { can } from "@/lib/permissions";

export const runtime = "nodejs";

/** Tally XML (masters + vouchers) for a date range: Gateway of Tally → Import → Data. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "money.ledger", "export")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const url = new URL(req.url);
  const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return NextResponse.json({ error: "Give from and to dates (yyyy-mm-dd)." }, { status: 400 });
  const types = (url.searchParams.get("types") ?? "").split(",").filter(Boolean);
  try {
    const { xml, count } = await tallyExportData(user.companyId, from, to, types);
    await writeAudit({ companyId: user.companyId, user, action: "print", entity: "TallyExport", entityId: `${from}_${to}`, label: `Tally export ${from} to ${to} (${count} vouchers)` });
    return new NextResponse(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="tally_${from}_${to}.xml"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 422 });
  }
}
