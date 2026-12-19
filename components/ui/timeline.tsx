import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export type TimelineEvent = { id: string; at: Date | string; who: string; what: string; detail?: React.ReactNode; tone?: "neutral" | "success" | "attention" | "danger" };

/** Activity / audit timeline shown on every record. */
export function Timeline({ events, className }: { events: TimelineEvent[]; className?: string }) {
  return (
    <ol className={cn("relative space-y-4 border-l border-border pl-4", className)}>
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span
            className={cn(
              "absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-surface",
              e.tone === "success" ? "bg-success" : e.tone === "attention" ? "bg-accent" : e.tone === "danger" ? "bg-danger" : "bg-border-strong",
            )}
            aria-hidden
          />
          <p className="text-sm">
            <span className="font-medium">{e.who}</span> <span className="text-muted">{e.what}</span>
          </p>
          <p className="font-mono text-xs text-subtle">{formatDateTime(e.at)}</p>
          {e.detail && <div className="mt-1 text-xs text-muted">{e.detail}</div>}
        </li>
      ))}
    </ol>
  );
}
