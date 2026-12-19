import type { Metadata } from "next";
import { PurchaseNewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "New · RFQs & quotes" };
export default function Page() {
  return <PurchaseNewPage type="RFQ" />;
}
