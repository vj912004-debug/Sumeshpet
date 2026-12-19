import type { Metadata } from "next";
import { PurchaseListPage } from "../_docs/pages";

export const metadata: Metadata = { title: "Purchase indents" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <PurchaseListPage type="IND" searchParams={searchParams} />;
}
