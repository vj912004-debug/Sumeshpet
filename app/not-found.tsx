import Link from "next/link";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto mt-24 w-full max-w-xl px-4">
      <EmptyState icon={Compass} title="Page not found" description="The link may be old, or the record was moved. Press Ctrl+K to search for it." actions={<Button variant="primary" asChild><Link href="/today">Go to Today</Link></Button>} />
    </div>
  );
}
