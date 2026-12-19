import type { Metadata } from "next";
import { DocListPage } from "../../sell/_docs/pages";

export const metadata: Metadata = { title: "Credit notes" };
export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <DocListPage type="CN" searchParams={searchParams} />;
}
