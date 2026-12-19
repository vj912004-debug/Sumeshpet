import { formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Right-aligned monospace INR amount for grids and totals. */
export function Amount({ value, className, muted }: { value: string | number | { toString(): string }; className?: string; muted?: boolean }) {
  const s = formatINR(value);
  return (
    <span className={cn("num font-mono text-right whitespace-nowrap", s.startsWith("-") && "text-danger", muted && "text-muted", className)}>
      {s}
    </span>
  );
}
