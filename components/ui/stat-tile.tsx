import { TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

/** Owner-cockpit big-number tile with optional delta and mini trend. */
export function StatTile({
  label,
  value,
  delta,
  deltaLabel,
  trend,
  tone = "neutral",
  className,
}: {
  label: string;
  value: string;
  delta?: number; // percent
  deltaLabel?: string;
  trend?: number[];
  tone?: "neutral" | "attention" | "danger" | "success";
  className?: string;
}) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className={cn("relative overflow-hidden rounded-lg border border-border bg-surface p-4", className)}>
      {tone !== "neutral" && (
        <span
          className={cn("absolute inset-y-0 left-0 w-0.5", tone === "attention" && "bg-accent", tone === "danger" && "bg-danger", tone === "success" && "bg-success")}
          aria-hidden
        />
      )}
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="num mt-1 font-mono text-2xl font-semibold tracking-tight">{value}</p>
      <div className="mt-2 flex items-end justify-between gap-2">
        {delta !== undefined ? (
          <span className={cn("inline-flex items-center gap-1 text-xs font-medium", up ? "text-success" : "text-danger")}>
            {up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
            {up ? "+" : ""}
            {delta.toFixed(1)}% <span className="font-normal text-subtle">{deltaLabel ?? "vs last month"}</span>
          </span>
        ) : (
          <span className="text-xs text-subtle">{deltaLabel}</span>
        )}
        {trend && trend.length > 1 && <Sparkline values={trend} />}
      </div>
    </div>
  );
}

export function Sparkline({ values, width = 72, height = 22 }: { values: number[]; width?: number; height?: number }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * width},${height - 2 - ((v - min) / span) * (height - 4)}`)
    .join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="text-muted" aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
