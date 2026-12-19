import type { Metadata } from "next";
import { PurchaseNewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "New · Goods receipts" };
export default function Page() {
  return <PurchaseNewPage type="GRN" />;
}
