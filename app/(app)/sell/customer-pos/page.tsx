import type { Metadata } from "next";
import { DocListPage } from "../_docs/pages";

export const metadata: Metadata = { title: "Customer POs" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DocListPage type="CPO" searchParams={searchParams} />;
}
