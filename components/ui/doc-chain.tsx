import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export type ChainNode = {
  type: string; // e.g. "QTN"
  docNo?: string; // missing = ghost (next step not yet created)
  href?: string;
  status?: string;
  current?: boolean;
  /** For ghost chips: label of the convert action */
  convertLabel?: string;
};

/**
 * Document Chain Strip — every linked document as a chip, the current one
 * highlighted, missing next steps as ghost chips with a Convert action.
 */
export function DocChainStrip({ nodes, onConvert, className }: { nodes: ChainNode[]; onConvert?: (type: string) => void; className?: string }) {
  return (
    <nav aria-label="Document chain" className={cn("flex items-center gap-1 overflow-x-auto py-1", className)}>
      {nodes.map((n, i) => (
        <div key={`${n.type}-${i}`} className="flex shrink-0 items-center gap-1">
          {i > 0 && <ChevronRight className="size-3.5 text-subtle" aria-hidden />}
          {n.docNo ? (
            <Link
              href={n.href ?? "#"}
              aria-current={n.current ? "page" : undefined}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 font-mono text-xs transition-colors",
                n.current
                  ? "border-accent bg-accent-soft text-accent-text font-semibold"
                  : "border-border bg-surface text-foreground hover:border-border-strong hover:bg-surface-2",
              )}
            >
              {n.docNo}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => onConvert?.(n.type)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-dashed border-border-strong px-2 text-xs text-muted transition-colors hover:border-accent hover:text-accent-text"
            >
              <Plus className="size-3" aria-hidden />
              {n.convertLabel ?? `Convert to ${n.type}`}
            </button>
          )}
        </div>
      ))}
    </nav>
  );
}
