import type { Metadata } from "next";
import { PurchaseListPage } from "../_docs/pages";

export const metadata: Metadata = { title: "Purchase bills" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <PurchaseListPage type="BILL" searchParams={searchParams} />;
}
