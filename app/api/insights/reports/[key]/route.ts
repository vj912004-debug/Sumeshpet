import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can } from "@/lib/permissions";
import { paramsLabel, reportByKey, resolveParams } from "@/server/reports/catalog";
import { canRunReport } from "@/server/reports/access";
import { reportWorkbook } from "@/server/reports/export";
import { xlsxResponse } from "@/server/xlsx";

export const runtime = "nodejs";

/** Excel export of a library report with the parameters in the query string. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { key } = await params;
  const def = reportByKey(key);
  if (!def || !canRunReport(user.permissions, def) || !can(user.permissions, "insights.reports", "export")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const p = resolveParams(def, { from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined, asOf: sp.get("asOf") ?? undefined, period: sp.get("period") ?? undefined });
  const { buf, fileName } = await reportWorkbook(user.companyId, def, p);
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "Report", entityId: def.key, label: `${def.name} (${paramsLabel(def, p)}) exported` });
  return xlsxResponse(buf, fileName);
}
