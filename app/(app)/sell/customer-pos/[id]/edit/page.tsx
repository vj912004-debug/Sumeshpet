import type { Metadata } from "next";
import { DocEditPage } from "../../../_docs/pages";

export const metadata: Metadata = { title: "Edit · Customer POs" };
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DocEditPage type="CPO" params={params} />;
}
