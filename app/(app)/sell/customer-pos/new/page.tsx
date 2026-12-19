import type { Metadata } from "next";
import { DocNewPage } from "../../_docs/pages";

export const metadata: Metadata = { title: "New · Customer POs" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DocNewPage type="CPO" searchParams={searchParams} />;
}
