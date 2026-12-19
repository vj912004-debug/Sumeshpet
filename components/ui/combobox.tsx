"use client";
import * as React from "react";
import { Command } from "cmdk";
import { Check, ChevronsUpDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./overlay";
import { inputClass } from "./input";
import { cn } from "@/lib/utils";

export type ComboOption = { value: string; label: string; hint?: string; keywords?: string[] };

/**
 * Searchable select (customers, items). Opens on click, Enter, Space,
 * ArrowDown or typing; filters by label, hint and keywords.
 */
export const Combobox = React.forwardRef<HTMLButtonElement, {
  id?: string; value: string | null | undefined; onChange: (v: string) => void; options: ComboOption[]; placeholder?: string;
  className?: string; contentClassName?: string; invalid?: boolean; disabled?: boolean; "aria-label"?: string; emptyText?: string; footer?: React.ReactNode;
}>(function Combobox({ id, value, onChange, options, placeholder = "Select…", className, contentClassName, invalid, disabled, emptyText = "No match", footer, ...rest }, ref) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const selected = options.find((o) => o.value === value);
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
      <PopoverTrigger asChild>
        <button
          ref={ref} id={id} type="button" disabled={disabled} aria-label={rest["aria-label"]} aria-invalid={invalid || undefined} aria-expanded={open} role="combobox"
          onKeyDown={(e) => { if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && /\S/.test(e.key)) { setQuery(e.key); setOpen(true); e.preventDefault(); } }}
          className={cn(inputClass, "flex items-center justify-between gap-2 text-left", !selected && "text-subtle", className)}
        >
          <span className="truncate">{selected ? selected.label : placeholder}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-subtle" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn("w-[--radix-popover-trigger-width] min-w-72 p-0", contentClassName)}>
        <Command loop>
          <Command.Input autoFocus value={query} onValueChange={setQuery} placeholder="Type to search…" className="h-9 w-full border-b border-border bg-transparent px-3 text-sm outline-none placeholder:text-subtle" />
          <Command.List className="max-h-72 overflow-y-auto p-1">
            <Command.Empty className="px-3 py-6 text-center text-sm text-muted">{emptyText}</Command.Empty>
            {options.map((o) => (
              <Command.Item key={o.value} value={`${o.label} ${o.hint ?? ""} ${(o.keywords ?? []).join(" ")} ${o.value}`} onSelect={() => { onChange(o.value); setOpen(false); setQuery(""); }}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm data-[selected=true]:bg-selected">
                <Check className={cn("size-3.5 shrink-0", o.value === value ? "opacity-100" : "opacity-0")} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.hint && <span className="shrink-0 font-mono text-xs text-subtle">{o.hint}</span>}
              </Command.Item>
            ))}
          </Command.List>
          {footer && <div className="border-t border-border p-1">{footer}</div>}
        </Command>
      </PopoverContent>
    </Popover>
  );
});
