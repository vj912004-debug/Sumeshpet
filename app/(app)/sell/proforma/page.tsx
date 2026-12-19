import type { Metadata } from "next";
import { DocListPage } from "../_docs/pages";

export const metadata: Metadata = { title: "Proforma invoices" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DocListPage type="PI" searchParams={searchParams} />;
}
