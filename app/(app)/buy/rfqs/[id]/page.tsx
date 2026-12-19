import type { Metadata } from "next";
import { PurchaseViewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "RFQs & quotes" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PurchaseViewPage type="RFQ" params={params} />;
}
