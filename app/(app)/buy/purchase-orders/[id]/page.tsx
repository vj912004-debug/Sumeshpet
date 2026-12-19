import type { Metadata } from "next";
import { PurchaseViewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "Purchase orders" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseViewPage type="PO" params={params} />;
}
