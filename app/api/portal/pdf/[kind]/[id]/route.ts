import { NextResponse } from "next/server";
import { getPortalUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { portalCanSee } from "@/server/queries/portal";
import { PDF_KINDS, pdfEntity, pdfResponse, renderAnyPdf, type PdfKind } from "@/server/pdf/any-pdf";

export const runtime = "nodejs";

/** Customer-portal PDF download: only documents that belong to the signed-in customer. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const p = await getPortalUser();
  if (!p) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { kind, id } = await params;
  if (!PDF_KINDS.includes(kind as PdfKind) || !(await portalCanSee(p, kind as PdfKind, id))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const r = await renderAnyPdf(p.companyId, kind as PdfKind, id);
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await writeAudit({ companyId: p.companyId, user: { id: p.id, name: `${p.name} (portal)` }, action: "print", entity: pdfEntity(kind as PdfKind), entityId: id, label: `${r.docNo} · portal` });
  return pdfResponse(req, r);
}
