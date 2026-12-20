"use client";
import * as React from "react";
import { Loader2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Small "why?" dialog used for cancel / reject / close with a required note. */
export function ReasonDialog({ open, onOpenChange, title, description, label = "Reason", confirmLabel, danger, onConfirm, busy }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; label?: string; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: (text: string) => Promise<boolean | void>;
}) {
  const [text, setText] = React.useState("");
  React.useEffect(() => { if (open) setText(""); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description} className="w-[min(94vw,480px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return; const ok = await onConfirm(text.trim()); if (ok !== false) onOpenChange(false); }}>
          <Field label={label} htmlFor="reason-text" required><Textarea id="reason-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Back</Button>
            <Button type="submit" variant={danger ? "danger" : "primary"} disabled={busy || !text.trim()}>{busy && <Loader2 className="animate-spin" />}{confirmLabel}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Row of filter chips with counts (the same look as the rent lists). */
export function FilterChips<T>({ filters, rows, value, onChange, dangerKeys = [] }: { filters: { key: string; label: string; match: (r: T) => boolean }[]; rows: T[]; value: string; onChange: (k: string) => void; dangerKeys?: string[] }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Filter">
      {filters.map((x) => {
        const n = rows.filter(x.match).length;
        return (
          <button key={x.key} type="button" role="radio" aria-checked={value === x.key} onClick={() => onChange(x.key)}
            className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", value === x.key ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2", dangerKeys.includes(x.key) && n > 0 && "text-danger")}>
            {x.label} <span className="font-mono text-subtle">{n}</span>
          </button>
        );
      })}
    </div>
  );
}

export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [v, setV] = React.useState<T>(initial);
  const set = <K extends keyof T>(k: K) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  return { v, setV, set };
}

/** Verdict chip colours for oil results. */
export const VERDICT_TONE: Record<string, string> = { PASS: "text-success", WARN: "text-accent-text", FAIL: "text-danger" };

/** Open-state for a "create" dialog that also opens from a `?new=1` deep link (command palette). */
export function useNewParam(allowed: boolean): [boolean, (open: boolean, then?: string) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(allowed && params.get("new") === "1");
  /** `then` is where to go after closing (one navigation, so it can't race the `?new=1` clean-up). */
  const set = React.useCallback((o: boolean, then?: string) => {
    setOpen(o);
    if (then) router.replace(then);
    else if (!o && params.get("new")) {
      const rest = new URLSearchParams(params.toString());
      rest.delete("new");
      router.replace(rest.size ? `${pathname}?${rest}` : pathname);
    }
  }, [params, router, pathname]);
  return [open, set];
}
