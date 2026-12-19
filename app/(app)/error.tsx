"use client";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-10 w-full max-w-xl">
      <EmptyState
        icon={AlertTriangle}
        title="Something went wrong on this screen"
        description={`Your data is safe. Try again; if it keeps happening, share this reference with support: ${error.digest ?? "n/a"}.`}
        actions={<Button variant="primary" onClick={reset}><RotateCcw /> Try again</Button>}
      />
    </div>
  );
}
