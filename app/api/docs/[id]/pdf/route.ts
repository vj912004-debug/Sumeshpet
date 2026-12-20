import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { canAccessDoc } from "@/lib/doc-access";
import { loadSalesDocForPdf, renderSalesDocPdf } from "@/server/pdf/sales-doc-render";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const d = await loadSalesDocForPdf(user.companyId, id);
  if (!d || !canAccessDoc(user.permissions, d.docType, d.kind)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { buf, docNo, fileName } = await renderSalesDocPdf(user.companyId, d);
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "SalesDoc", entityId: d.id, label: docNo });
  const download = new URL(req.url).searchParams.has("download");
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`, "Cache-Control": "private, no-store" } });
}
