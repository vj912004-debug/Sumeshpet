import type { Metadata } from "next";
import { PurchaseNewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "New · Purchase indents" };
export default function Page() {
  return <PurchaseNewPage type="IND" />;
}
