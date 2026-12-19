import type { Metadata } from "next";
import { DocNewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "New · Proforma invoices" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DocNewPage type="PI" searchParams={searchParams} />;
}
