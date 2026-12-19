"use client";
import * as React from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/input";
import { Checkbox, Dialog, DialogContent } from "@/components/ui/overlay";
import { Amount } from "@/components/ui/amount";
import { configure, configuratorChoices, type ConfigItem, type ConfiguredLine } from "@/lib/configurator";
import { formatIndianNumber } from "@/lib/format";

const MOUNT: Record<string, string> = { TROLLEY: "Trolley", SKID: "Skid", VEHICLE: "Vehicle mounted" };

/** Machine configurator: capacity × stages × mounting + automation + add-ons → priced lines. */
export function ConfiguratorDialog({ open, onOpenChange, items, onAdd }: { open: boolean; onOpenChange: (v: boolean) => void; items: ConfigItem[]; onAdd: (lines: ConfiguredLine[]) => void }) {
  const choices = React.useMemo(() => configuratorChoices(items), [items]);
  const [cap, setCap] = React.useState<number>(choices.capacities[0] ?? 0);
  const [stages, setStages] = React.useState<number>(choices.stages.includes(2) ? 2 : (choices.stages[0] ?? 1));
  const [mount, setMount] = React.useState<string>(choices.mountings[0] ?? "TROLLEY");
  const [automation, setAutomation] = React.useState<string>("");
  const [addOns, setAddOns] = React.useState<string[]>([]);
  const result = configure(items, { capacityLph: cap, stages, mounting: mount, automationId: automation || null, addOnIds: addOns });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Configure a filtration plant" description="Pick the plant; the base model, automation and add-ons are added as priced lines." className="max-w-xl">
        {choices.capacities.length === 0 ? <p className="text-sm text-muted">No configurator base models are set up. Mark finished machines as “Base model in configurator” in Items.</p> : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Capacity" htmlFor="cfg-cap"><NativeSelect id="cfg-cap" value={cap} onChange={(e) => setCap(Number(e.target.value))}>{choices.capacities.map((c) => <option key={c} value={c}>{formatIndianNumber(c, 0)} LPH</option>)}</NativeSelect></Field>
              <Field label="Stages" htmlFor="cfg-st"><NativeSelect id="cfg-st" value={stages} onChange={(e) => setStages(Number(e.target.value))}>{choices.stages.map((s) => <option key={s} value={s}>{s === 2 ? "Double stage" : "Single stage"}</option>)}</NativeSelect></Field>
              <Field label="Mounting" htmlFor="cfg-m"><NativeSelect id="cfg-m" value={mount} onChange={(e) => setMount(e.target.value)}>{choices.mountings.map((m) => <option key={m} value={m}>{MOUNT[m] ?? m}</option>)}</NativeSelect></Field>
            </div>
            <Field label="Automation level" htmlFor="cfg-a"><NativeSelect id="cfg-a" value={automation} onChange={(e) => setAutomation(e.target.value)}><option value="">Standard (manual)</option>{choices.automation.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</NativeSelect></Field>
            {choices.addOns.length > 0 && (
              <fieldset>
                <legend className="mb-1 text-xs font-medium text-muted">Add-ons</legend>
                <div className="grid grid-cols-2 gap-1.5">
                  {choices.addOns.map((o) => (
                    <label key={o.id} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-sm">
                      <Checkbox checked={addOns.includes(o.id)} onCheckedChange={(v) => setAddOns((s) => v ? [...s, o.id] : s.filter((x) => x !== o.id))} aria-label={o.name} />
                      <span className="truncate">{o.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="rounded-lg border border-border bg-surface-2 p-3">
              {"error" in result ? <p role="alert" className="text-sm text-danger">{result.error}</p> : (
                <>
                  <ul className="space-y-1 text-sm">{result.lines.map((l) => <li key={l.itemId} className="flex justify-between gap-3"><span className="truncate"><span className="mr-2 font-mono text-xs text-subtle">{l.code}</span>{l.name}</span><Amount value={l.rate} /></li>)}</ul>
                  <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm font-semibold"><span>Before tax</span><Amount value={result.total} /></div>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button variant="primary" disabled={"error" in result} onClick={() => { if (!("error" in result)) { onAdd(result.lines); onOpenChange(false); } }}><Settings2 /> Add to document</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
