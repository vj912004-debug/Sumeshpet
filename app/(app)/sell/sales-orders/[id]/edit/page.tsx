import type { Metadata } from "next";
import { DocEditPage } from "../../../_docs/pages";

export const metadata: Metadata = { title: "Edit · Sales orders" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DocEditPage type="SO" params={params} />;
}
