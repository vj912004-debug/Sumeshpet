import type { Metadata } from "next";
import { PurchaseViewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "Purchase bills" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseViewPage type="BILL" params={params} />;
}
