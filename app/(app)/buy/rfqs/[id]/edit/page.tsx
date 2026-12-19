import type { Metadata } from "next";
import { PurchaseEditPage } from "../../../_docs/pages";

export const metadata: Metadata = { title: "Edit · RFQs & quotes" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseEditPage type="RFQ" params={params} />;
}
