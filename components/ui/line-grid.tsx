"use client";
import * as React from "react";
import Decimal from "decimal.js";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "./button";
import { Kbd } from "./misc";
import { formatINR, formatIndianNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type GridLine = { id: string; item: string; hsn: string; qty: string; rate: string; gstPct: string };

const COLS = ["item", "hsn", "qty", "rate", "gstPct"] as const;
type Col = (typeof COLS)[number];
const NUMERIC: Col[] = ["qty", "rate", "gstPct"];

const dec = (s: string) => {
  try {
    return new Decimal(s || 0);
  } catch {
    return new Decimal(0);
  }
};

export function lineAmount(l: GridLine) {
  return dec(l.qty).mul(dec(l.rate)).toDecimalPlaces(2);
}

let seq = 0;
const newId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;
export const emptyLine = (): GridLine => ({ id: newId(), item: "", hsn: "", qty: "1", rate: "0", gstPct: "18" });

/**
 * Spreadsheet-like line entry (preview of the Phase 1 document grid).
 * Tab / Shift+Tab / Enter move between cells · Alt+N new line · Ctrl+D duplicate line ·
 * Ctrl+Delete remove line · totals recompute live with Decimal math.
 */
export function LineGrid({ value, onChange, interState = false }: { value: GridLine[]; onChange: (v: GridLine[]) => void; interState?: boolean }) {
  const refs = React.useRef(new Map<string, HTMLInputElement>());
  const focusCell = (row: number, col: number) => requestAnimationFrame(() => refs.current.get(`${row}:${col}`)?.focus());

  const update = (i: number, col: Col, v: string) => onChange(value.map((l, idx) => (idx === i ? { ...l, [col]: v } : l)));

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    if (e.altKey && e.key.toLowerCase() === "n") {
      e.preventDefault();
      const next = [...value];
      next.splice(row + 1, 0, emptyLine());
      onChange(next);
      focusCell(row + 1, 0);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      const next = [...value];
      next.splice(row + 1, 0, { ...value[row]!, id: newId() });
      onChange(next);
      focusCell(row + 1, col);
    } else if ((e.ctrlKey || e.metaKey) && e.key === "Delete" && value.length > 1) {
      e.preventDefault();
      onChange(value.filter((_, i) => i !== row));
      focusCell(Math.max(0, row - 1), col);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (col < COLS.length - 1) focusCell(row, col + 1);
      else if (row < value.length - 1) focusCell(row + 1, 0);
      else {
        onChange([...value, emptyLine()]);
        focusCell(row + 1, 0);
      }
    } else if (e.key === "ArrowDown" && row < value.length - 1) {
      e.preventDefault();
      focusCell(row + 1, col);
    } else if (e.key === "ArrowUp" && row > 0) {
      e.preventDefault();
      focusCell(row - 1, col);
    }
  };

  const subtotal = value.reduce((s, l) => s.add(lineAmount(l)), new Decimal(0));
  const tax = value.reduce((s, l) => s.add(lineAmount(l).mul(dec(l.gstPct)).div(100)), new Decimal(0)).toDecimalPlaces(2);
  const gross = subtotal.add(tax);
  const rounded = gross.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const roundOff = rounded.sub(gross);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-surface-2 text-xs text-muted">
            <tr>
              <th className="w-10 px-2 py-2 text-left font-medium">#</th>
              <th className="px-2 py-2 text-left font-medium">Item / description</th>
              <th className="w-28 px-2 py-2 text-left font-medium">HSN/SAC</th>
              <th className="w-24 px-2 py-2 text-right font-medium">Qty</th>
              <th className="w-36 px-2 py-2 text-right font-medium">Rate (₹)</th>
              <th className="w-20 px-2 py-2 text-right font-medium">GST %</th>
              <th className="w-40 px-2 py-2 text-right font-medium">Amount</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {value.map((l, row) => (
              <tr key={l.id} className="border-t border-border focus-within:bg-accent-soft/40">
                <td className="px-2 font-mono text-xs text-subtle">{row + 1}</td>
                {COLS.map((c, col) => (
                  <td key={c} className="p-0">
                    <input
                      ref={(el) => {
                        if (el) refs.current.set(`${row}:${col}`, el);
                        else refs.current.delete(`${row}:${col}`);
                      }}
                      value={l[c]}
                      onChange={(e) => update(row, c, e.target.value)}
                      onKeyDown={(e) => onKeyDown(e, row, col)}
                      onFocus={(e) => NUMERIC.includes(c) && e.target.select()}
                      inputMode={NUMERIC.includes(c) ? "decimal" : undefined}
                      aria-label={`Line ${row + 1} ${c}`}
                      className={cn(
                        "h-row w-full bg-transparent px-2 outline-none focus:bg-surface focus:shadow-[inset_0_0_0_2px_var(--accent)]",
                        (NUMERIC.includes(c) || c === "hsn") && "font-mono",
                        NUMERIC.includes(c) && "text-right",
                      )}
                    />
                  </td>
                ))}
                <td className="num px-2 text-right font-mono">{formatIndianNumber(lineAmount(l))}</td>
                <td className="px-1">
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove line ${row + 1}`} disabled={value.length === 1} onClick={() => onChange(value.filter((_, i) => i !== row))}>
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4 border-t border-border p-3">
        <div className="space-y-2">
          <Button size="sm" variant="ghost" onClick={() => { onChange([...value, emptyLine()]); focusCell(value.length, 0); }}><Plus /> Add line</Button>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-subtle">
            <span><Kbd>Tab</Kbd>/<Kbd>Enter</Kbd> next cell</span>
            <span><Kbd>Alt</Kbd>+<Kbd>N</Kbd> new line</span>
            <span><Kbd>Ctrl</Kbd>+<Kbd>D</Kbd> duplicate</span>
            <span><Kbd>Ctrl</Kbd>+<Kbd>Del</Kbd> remove</span>
          </p>
        </div>
        <dl className="num w-72 space-y-1 font-mono text-sm">
          <div className="flex justify-between"><dt className="font-sans text-muted">Subtotal</dt><dd>{formatINR(subtotal)}</dd></div>
          {interState ? (
            <div className="flex justify-between"><dt className="font-sans text-muted">IGST</dt><dd>{formatINR(tax)}</dd></div>
          ) : (
            <>
              <div className="flex justify-between"><dt className="font-sans text-muted">CGST</dt><dd>{formatINR(tax.div(2).toDecimalPlaces(2))}</dd></div>
              <div className="flex justify-between"><dt className="font-sans text-muted">SGST</dt><dd>{formatINR(tax.sub(tax.div(2).toDecimalPlaces(2)))}</dd></div>
            </>
          )}
          <div className="flex justify-between text-muted"><dt className="font-sans">Round off</dt><dd>{formatINR(roundOff)}</dd></div>
          <div className="flex justify-between border-t border-border pt-1 text-base font-semibold"><dt className="font-sans">Grand total</dt><dd>{formatINR(rounded)}</dd></div>
        </dl>
      </div>
    </div>
  );
}
