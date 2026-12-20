import { NextResponse } from "next/server";
import { writeAudit } from "@/server/audit";
import { shareSecretForVerify } from "@/server/services/messaging";
import { verifyShareToken } from "@/lib/platform";
import { PDF_KINDS, pdfEntity, pdfResponse, renderAnyPdf, type PdfKind } from "@/server/pdf/any-pdf";

export const runtime = "nodejs";

/**
 * Public, time-limited link to a document PDF (sent by WhatsApp / e-mail).
 * The token is HMAC-signed and carries its own expiry; an expired or altered link shows a plain notice.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = verifyShareToken(shareSecretForVerify(), decodeURIComponent(token));
  const gone = () => new NextResponse("<!doctype html><meta name=viewport content='width=device-width'><title>Link expired</title><body style='font-family:system-ui;padding:2rem;max-width:32rem'><h1 style='font-size:1.2rem'>This link has expired</h1><p>Please ask Sumesh Petroleum to send the document again.</p>", { status: 410, headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex" } });
  if (!t || !PDF_KINDS.includes(t.kind as PdfKind)) return gone();
  const r = await renderAnyPdf(null, t.kind as PdfKind, t.id);
  if (!r) return gone();
  await writeAudit({ companyId: r.companyId, user: null, action: "print", entity: pdfEntity(t.kind as PdfKind), entityId: t.id, label: `${r.docNo} · opened from shared link` });
  return pdfResponse(req, r);
}
