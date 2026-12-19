import type { Metadata } from "next";
import { prisma } from "@/server/db";
import { resolveQr } from "@/server/services/service-calls";
import { Logo } from "@/components/shell/rail";
import { QrCallForm } from "./qr-call-form";

export const metadata: Metadata = { title: "Request service", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Public page behind the QR sticker on a transformer or a rental machine. No login. */
export default async function QrPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const q = token.length >= 10 && token.length <= 64 ? await resolveQr(token) : null;
  const company = q ? await prisma.company.findUnique({ where: { id: q.companyId }, select: { legalName: true, phone: true } }) : null;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5">
      <header className="flex items-center gap-3">
        <Logo className="size-9" />
        <div className="leading-tight">
          <p className="font-semibold">{company?.legalName ?? "Sumesh Petroleum"}</p>
          <p className="text-xs text-muted">Service request</p>
        </div>
      </header>
      {!q ? (
        <section className="rounded-lg border border-border bg-surface p-5">
          <h1 className="text-lg font-semibold">This QR code is not recognised</h1>
          <p className="mt-1 text-sm text-muted">The sticker may be old or damaged. Please call our service desk instead.</p>
        </section>
      ) : (
        <>
          <section className="rounded-lg border border-border bg-surface p-4">
            <p className="text-xs uppercase tracking-wide text-muted">{q.kind === "rental" ? "Rental machine" : "Equipment"}</p>
            <h1 className="mt-0.5 text-lg font-semibold">{q.label}</h1>
            {q.serialNo && <p className="font-mono text-sm text-muted">Serial {q.serialNo}</p>}
            {q.customerName && <p className="mt-1 text-sm">{q.customerName}</p>}
          </section>
          {q.customerId ? (
            <QrCallForm token={token} />
          ) : (
            <section className="rounded-lg border border-border bg-surface p-5 text-sm">This machine is not on hire right now, so a request cannot be raised here. Please call us{company?.phone ? ` on ${company.phone}` : ""}.</section>
          )}
          {company?.phone && <p className="text-center text-sm text-muted">Urgent? Call <a className="font-medium text-info underline" href={`tel:${company.phone}`}>{company.phone}</a></p>}
        </>
      )}
    </main>
  );
}
