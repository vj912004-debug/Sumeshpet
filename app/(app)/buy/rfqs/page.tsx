import type { Metadata } from "next";
import { PurchaseListPage } from "../_docs/pages";

export const metadata: Metadata = { title: "RFQs & quotes" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <PurchaseListPage type="RFQ" searchParams={searchParams} />;
}
