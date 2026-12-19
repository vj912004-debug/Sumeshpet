import "server-only";
import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { prisma } from "@/server/db";
import { SimplePdf, type PdfCompany, type SimplePdfData } from "./simple-pdf";

export async function pdfCompany(companyId: string): Promise<PdfCompany> {
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  return { legalName: c.legalName, gstin: c.gstin, pan: c.pan, address: [c.addressLine1, c.addressLine2, c.city, `${c.state} ${c.pincode}`].filter(Boolean).join(", "), phone: c.phone, email: c.email };
}

/** Render a SimplePdf and wrap it in an inline (or ?download) response. */
export async function simplePdfResponse(req: Request, data: SimplePdfData): Promise<NextResponse> {
  const buf = await renderToBuffer(createElement(SimplePdf, { d: data }) as Parameters<typeof renderToBuffer>[0]);
  const download = new URL(req.url).searchParams.has("download");
  const file = `${data.docNo.replace(/[^\w.-]+/g, "_")}.pdf`;
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${file}"`, "Cache-Control": "private, no-store" } });
}

export const addrLine = (a: unknown) => {
  const x = (a ?? {}) as Record<string, string>;
  return [x.line1, x.line2, x.city, x.state && `${x.state} ${x.pincode ?? ""}`].filter(Boolean).join(", ");
};
