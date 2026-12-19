import type { Metadata } from "next";
import { PurchaseEditPage } from "../../../_docs/pages";

export const metadata: Metadata = { title: "Edit · Purchase bills" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseEditPage type="BILL" params={params} />;
}
