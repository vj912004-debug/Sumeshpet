"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Ban, Download, FilePlus2, FileSpreadsheet, Inbox, Mail, MessageCircle, Moon, MoreHorizontal, Pencil, Send, Sun, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Amount } from "@/components/ui/amount";
import { Avatar, DocNo, Kbd, Separator, Skeleton } from "@/components/ui/misc";
import { DocChainStrip } from "@/components/ui/doc-chain";
import { NextBestActionBar } from "@/components/ui/next-action";
import { EmptyState } from "@/components/ui/empty-state";
import { StatTile } from "@/components/ui/stat-tile";
import { Timeline } from "@/components/ui/timeline";
import { DataTable } from "@/components/ui/data-table";
import { LineGrid, emptyLine, type GridLine } from "@/components/ui/line-grid";
import {
  Checkbox, Dialog, DialogContent, DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
  SheetContent, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Tooltip,
} from "@/components/ui/overlay";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { formatDate } from "@/lib/format";
import { Dialog as D } from "radix-ui";

const SECTIONS = [
  ["foundations", "Foundations"], ["actions", "Buttons"], ["forms", "Forms"], ["status", "Status"], ["signature", "Signature patterns"],
  ["cockpit", "Cockpit tiles"], ["grid", "Line-item grid"], ["table", "List + split view"], ["overlays", "Overlays"], ["states", "Empty & loading"],
] as const;

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4 border-b border-border pb-10 pt-8 first:pt-0">
      <h2 className="text-base font-semibold">{title}</h2>
      {description && <p className="mt-0.5 max-w-2xl text-sm text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const SWATCHES = [
  ["background", "Base"], ["surface", "Surface"], ["surface-2", "Surface 2"], ["border-strong", "Steel line"], ["ink", "Ink"],
  ["selected", "Selected"], ["accent", "Oil-gold"], ["success", "Teal · healthy"], ["danger", "Coral · overdue"], ["info", "Steel blue · info"],
] as const;

type Machine = { id: string; serial: string; model: string; lph: number; status: string; site: string; since: string; rate: number };
const MACHINES: Machine[] = Array.from({ length: 60 }, (_, i) => {
  const lph = [600, 1500, 3000, 4000, 6000, 8000, 12000][i % 7]!;
  return {
    id: `m${i}`,
    serial: `SP-RF-${String(2101 + i)}`,
    model: `OFP-${lph} ${i % 3 === 0 ? "DS" : "SS"}`,
    lph,
    status: ["Available", "On rent", "Reserved", "Maintenance", "In transit", "On rent"][i % 6]!,
    site: ["Yard · Makarpura", "Demo Utility, Bharuch", "Demo EPC, Pune", "Workshop", "En route Surat", "Demo OEM, Halol"][i % 6]!,
    since: new Date(Date.now() - (i % 40) * 86400000).toISOString(),
    rate: lph * 1.5,
  };
});

export function DesignGallery() {
  const { resolvedTheme, setTheme } = useTheme();
  const [density, setDensity] = React.useState<"comfortable" | "compact">("comfortable");
  const [lines, setLines] = React.useState<GridLine[]>([
    { id: "a", item: "Oil filtration plant 6000 LPH, double stage, trolley mounted", hsn: "84212300", qty: "1", rate: "1845000", gstPct: "18" },
    { id: "b", item: "Filter cartridge, 1 micron (set of 12)", hsn: "84219900", qty: "4", rate: "6850", gstPct: "18" },
    { id: "c", item: "Commissioning at site", hsn: "998719", qty: "1", rate: "35000", gstPct: "18" },
  ]);
  const [interState, setInterState] = React.useState(false);
  const { selectedId, select } = useSplitSelection();
  const selected = MACHINES.find((m) => m.id === selectedId);

  React.useEffect(() => {
    setDensity((document.documentElement.dataset.density as "comfortable" | "compact") ?? "comfortable");
  }, []);
  const applyDensity = (d: "comfortable" | "compact") => {
    document.documentElement.dataset.density = d;
    setDensity(d);
  };

  const columns = React.useMemo<ColumnDef<Machine, unknown>[]>(() => [
    { accessorKey: "serial", header: "Serial", size: 140, cell: ({ getValue }) => <DocNo>{String(getValue())}</DocNo> },
    { accessorKey: "model", header: "Model" },
    { accessorKey: "lph", header: "LPH", size: 90, meta: { align: "right" }, cell: ({ getValue }) => <span className="num font-mono">{Number(getValue()).toLocaleString("en-IN")}</span> },
    { accessorKey: "status", header: "Status", size: 130, cell: ({ getValue }) => <StatusPill status={String(getValue())} /> },
    { accessorKey: "site", header: "Location" },
    { accessorKey: "rate", header: "Rate / day", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={Number(getValue())} /> },
  ], []);

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 lg:grid-cols-[180px_1fr]">
      <nav aria-label="Sections" className="sticky top-0 hidden h-fit space-y-0.5 lg:block">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Design system</p>
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="block rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground">{label}</a>
        ))}
      </nav>

      <div className="min-w-0">
        <PageHeader
          title="Oil & Steel — Control Room"
          description="Every component used across Sumesh ERP, in one place. Switch theme and density to check both."
          actions={
            <>
              <Button variant="outline" size="sm" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
                {resolvedTheme === "dark" ? <Sun /> : <Moon />} {resolvedTheme === "dark" ? "Light" : "Dark"}
              </Button>
              <div className="inline-flex rounded-md border border-border-strong p-0.5" role="group" aria-label="Density">
                {(["comfortable", "compact"] as const).map((d) => (
                  <button key={d} type="button" onClick={() => applyDensity(d)} aria-pressed={density === d} className={`cursor-pointer rounded px-2.5 py-1 text-xs capitalize ${density === d ? "bg-ink text-ink-foreground" : "text-muted"}`}>{d}</button>
                ))}
              </div>
            </>
          }
        />

        <Section id="foundations" title="Foundations" description="Ink navy base, steel surfaces, oil-gold used sparingly for the primary action and for anything that needs attention. Inter for UI; JetBrains Mono for numbers that must align.">
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-10">
            {SWATCHES.map(([v, label]) => (
              <div key={v}>
                <div className="h-14 rounded-lg border border-border" style={{ background: `var(--${v})` }} />
                <p className="mt-1 text-xs font-medium">{label}</p>
                <p className="font-mono text-[10px] text-subtle">--{v}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Card><CardContent className="space-y-1">
              <p className="text-xl font-semibold tracking-tight">Heading · Inter 600</p>
              <p className="text-sm">Body text · Inter 400 · 14px. Calm, legible, dense when it needs to be.</p>
              <p className="text-xs text-muted">Muted helper text · 12px</p>
            </CardContent></Card>
            <Card><CardContent className="space-y-1 font-mono text-sm">
              <p><DocNo>QTN/26-27/0045 R1</DocNo></p>
              <p>24AAACS7101B1Z8 · SP-RF-2107</p>
              <p className="num">₹1,23,45,678.00 · 01-04-2026</p>
            </CardContent></Card>
          </div>
        </Section>

        <Section id="actions" title="Buttons" description="One amber primary per screen. Everything else is outline, ghost or ink.">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary"><FilePlus2 /> Convert to PI</Button>
            <Button variant="ink">Approve</Button>
            <Button variant="outline"><Download /> Export</Button>
            <Button variant="subtle">Save draft</Button>
            <Button variant="ghost"><Pencil /> Edit</Button>
            <Button variant="danger"><Ban /> Cancel document</Button>
            <Button variant="link">View audit</Button>
            <Button variant="outline" size="icon" aria-label="More"><MoreHorizontal /></Button>
            <Button variant="primary" disabled>Disabled</Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary">Small</Button>
            <Button size="lg" variant="primary">Large</Button>
            <span className="flex items-center gap-1 text-xs text-muted"><Kbd>Ctrl</Kbd><Kbd>S</Kbd> save · <Kbd>Ctrl</Kbd><Kbd>K</Kbd> command palette</span>
          </div>
        </Section>

        <Section id="forms" title="Forms" description="Labels above fields. Derived values show where they were fetched from. Errors are written in plain language.">
          <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
            <Field label="Customer" htmlFor="d-cust" required><Input id="d-cust" defaultValue="Demo Power Utility Ltd" /></Field>
            <Field label="Billing GSTIN" htmlFor="d-gst" fetchedFrom="Customer master"><Input id="d-gst" className="font-mono" defaultValue="24AAACD1234F1Z4" readOnly /></Field>
            <Field label="Place of supply" htmlFor="d-pos" error="GSTIN state code 24 does not match billing state Maharashtra.">
              <NativeSelect id="d-pos" aria-invalid defaultValue="27"><option value="24">24 · Gujarat</option><option value="27">27 · Maharashtra</option></NativeSelect>
            </Field>
            <Field label="Quote date" htmlFor="d-date" hint="DD-MM-YYYY"><Input id="d-date" className="font-mono" defaultValue={formatDate(new Date())} /></Field>
            <Field label="Remarks" htmlFor="d-notes" className="sm:col-span-2"><Textarea id="d-notes" placeholder="Visible on the printed document" /></Field>
            <label className="flex items-center gap-2 text-sm"><Checkbox defaultChecked /> Attach technical datasheet</label>
            <label className="flex items-center gap-2 text-sm"><Switch defaultChecked /> Reverse charge</label>
          </div>
        </Section>

        <Section id="status" title="Status pills" description="One vocabulary for every document and machine.">
          <div className="flex flex-wrap gap-2">
            {["Draft", "Pending approval", "Approved", "Sent", "Partially converted", "Converted", "Closed", "Cancelled", "Overdue"].map((s) => <StatusPill key={s} status={s} />)}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {["Available", "Reserved", "On rent", "In transit", "Maintenance"].map((s) => <StatusPill key={s} status={s} />)}
            <Separator orientation="vertical" className="mx-1 h-5" />
            <Badge tone="attention">AI-drafted</Badge><Badge tone="ink">HO</Badge><Badge tone="info">IGST</Badge><Badge>R1</Badge>
          </div>
        </Section>

        <Section id="signature" title="Signature patterns" description="The Document Chain Strip and the Next Best Action bar sit at the top of every transactional document.">
          <Card>
            <CardHeader className="flex-col items-stretch gap-3">
              <DocChainStrip
                nodes={[
                  { type: "LEAD", docNo: "LEAD/26-27/0012" },
                  { type: "QTN", docNo: "QTN/26-27/0045 R1" },
                  { type: "PI", docNo: "PI/26-27/0031" },
                  { type: "SO", docNo: "SO/26-27/0028", current: true },
                  { type: "WO", convertLabel: "Convert to Work order" },
                  { type: "TI", convertLabel: "Tax invoice" },
                ]}
                onConvert={(t) => toast(`Convert to ${t}`, { description: "Opens a pre-filled draft (Phase 1)." })}
              />
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-lg font-semibold">Sales order <DocNo className="text-muted">SO/26-27/0028</DocNo></h3>
                <StatusPill status="Approved" />
                <span className="ml-auto text-sm text-muted">Demo Power Utility Ltd · <Amount value="2214566" className="text-foreground" /></span>
              </div>
            </CardHeader>
            <CardContent>
              <NextBestActionBar
                hint="Approved · advance received"
                actions={[
                  { label: "Release work order", icon: FilePlus2, primary: true, onClick: () => toast.success("Work order drafted", { action: { label: "Undo", onClick: () => toast("Undone") } }) },
                  { label: "Send on WhatsApp", icon: MessageCircle },
                  { label: "Email confirmation", icon: Mail },
                ]}
              />
            </CardContent>
          </Card>
          <div className="mt-4 max-w-md">
            <Timeline events={[
              { id: "1", at: new Date(Date.now() - 86400000 * 3), who: "Demo Sales", what: "created QTN/26-27/0045", tone: "success" },
              { id: "2", at: new Date(Date.now() - 86400000 * 2), who: "Demo Owner", what: "approved discount 7.5%", tone: "attention" },
              { id: "3", at: new Date(Date.now() - 86400000), who: "Demo Sales", what: "converted to SO/26-27/0028", tone: "success", detail: "1 of 1 machines converted" },
            ]} />
          </div>
        </Section>

        <Section id="cockpit" title="Cockpit tiles" description="Big number, small trend. A colour edge only when something needs a look.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Sales this month" value="₹1.84 Cr" delta={12.6} trend={[1.1, 1.3, 1.2, 1.5, 1.6, 1.84]} />
            <StatTile label="Receivables > 90 days" value="₹18.20 L" delta={-4.2} tone="danger" trend={[22, 21, 20, 19, 18.2]} />
            <StatTile label="Idle machines" value="3" tone="attention" deltaLabel="" trend={[1, 2, 2, 4, 3]} />
            <StatTile label="SLA met" value="94%" tone="success" delta={1.8} trend={[88, 90, 91, 93, 94]} />
          </div>
        </Section>

        <Section id="grid" title="Keyboard-first line-item grid" description="Behaves like a spreadsheet. Totals use decimal maths with no floating-point drift; GST splits CGST/SGST or IGST by place of supply.">
          <label className="mb-3 flex items-center gap-2 text-sm"><Switch checked={interState} onCheckedChange={setInterState} /> Inter-state supply (IGST)</label>
          <LineGrid value={lines} onChange={setLines} interState={interState} />
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setLines([emptyLine()])}>Reset grid</Button>
        </Section>

        <Section id="table" title="List + split view" description="Click a row or use ↑/↓ to move; the detail panel updates without a page load. Pin to expand. Column chooser and export are built in.">
          <div className="flex h-[520px] flex-col">
            <SplitView
              list={<DataTable data={MACHINES} columns={columns} getRowId={(m) => m.id} selectedId={selectedId} onSelect={(m) => select(m.id)} searchPlaceholder="Filter serial, model, site…" exportFileName="fleet-demo" toolbar={<Button size="sm" variant="ghost"><FileSpreadsheet /> Saved: Idle &gt; 7 days</Button>} />}
              detailTitle={selected && <DocNo>{selected.serial}</DocNo>}
              detail={selected && (
                <div className="space-y-4">
                  <DocChainStrip nodes={[{ type: "RC", docNo: "RC/26-27/0007" }, { type: "DC", docNo: "DC/26-27/0019", current: true }, { type: "TI", convertLabel: "Monthly invoice" }]} />
                  <div className="flex items-center gap-2"><StatusPill status={selected.status} /><span className="text-sm text-muted">{selected.site}</span></div>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div><dt className="text-xs text-muted">Model</dt><dd>{selected.model}</dd></div>
                    <div><dt className="text-xs text-muted">Capacity</dt><dd className="font-mono">{selected.lph.toLocaleString("en-IN")} LPH</dd></div>
                    <div><dt className="text-xs text-muted">Since</dt><dd className="font-mono">{formatDate(selected.since)}</dd></div>
                    <div><dt className="text-xs text-muted">Rate / day</dt><dd><Amount value={selected.rate} /></dd></div>
                  </dl>
                  <NextBestActionBar actions={[{ label: "Extend contract", primary: true }, { label: "Raise breakdown call" }]} />
                </div>
              )}
            />
          </div>
        </Section>

        <Section id="overlays" title="Overlays" description="Dialogs for short tasks, the slide-over sheet for side work, menus for secondary actions.">
          <div className="flex flex-wrap gap-2">
            <Dialog>
              <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
              <DialogContent title="Mark quote as lost" description="The reason feeds the lost-quote analysis.">
                <Field label="Reason" htmlFor="lost"><NativeSelect id="lost"><option>Price too high</option><option>Lost to competitor</option><option>Project deferred</option></NativeSelect></Field>
                <div className="mt-4 flex justify-end gap-2"><Button variant="ghost">Cancel</Button><Button variant="primary">Mark lost</Button></div>
              </DialogContent>
            </Dialog>
            <D.Root>
              <D.Trigger asChild><Button variant="outline">Open sheet</Button></D.Trigger>
              <SheetContent title="Machine SP-RF-2107"><div className="p-4 text-sm text-muted">History, documents and QR label live here.</div></SheetContent>
            </D.Root>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline">Menu <MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem><Send /> Send</DropdownMenuItem>
                <DropdownMenuItem><Truck /> Create dispatch</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-danger"><Ban /> Cancel…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip content="Tooltips use the ink surface" side="top"><Button variant="outline">Hover me</Button></Tooltip>
            <Button variant="outline" onClick={() => toast.success("Quote sent to Demo Power Utility", { action: { label: "Undo", onClick: () => toast("Undone") } })}>Toast with undo</Button>
            <Button variant="outline" onClick={() => toast.error("Credit limit exceeded by ₹2,40,000 — owner approval needed")}>Error toast</Button>
          </div>
          <Tabs defaultValue="lines" className="mt-6 max-w-xl">
            <TabsList>
              <TabsTrigger value="lines">Lines</TabsTrigger>
              <TabsTrigger value="terms">Terms</TabsTrigger>
              <TabsTrigger value="files">Attachments</TabsTrigger>
              <TabsTrigger value="audit">Audit</TabsTrigger>
            </TabsList>
            <TabsContent value="lines" className="pt-3 text-sm text-muted">Line items appear here.</TabsContent>
            <TabsContent value="terms" className="pt-3 text-sm text-muted">Payment, delivery and warranty terms from templates.</TabsContent>
            <TabsContent value="files" className="pt-3 text-sm text-muted">Drawings, customer PO PDF, photos.</TabsContent>
            <TabsContent value="audit" className="pt-3 text-sm text-muted">Field-level change history.</TabsContent>
          </Tabs>
          <div className="mt-4 flex items-center gap-2"><Avatar name="Demo Owner" /><Avatar name="Sales Demo" /><Avatar name="Rental Manager" /></div>
        </Section>

        <Section id="states" title="Empty & loading states" description="Every empty list says what belongs there and offers the one useful action.">
          <div className="grid gap-4 lg:grid-cols-2">
            <EmptyState
              icon={Inbox}
              title="No rental contracts yet"
              description="Contracts are created from an approved rental quote. Machines, rates and the deposit are carried over automatically."
              actions={<><Button variant="outline"><FileSpreadsheet /> Import from Excel</Button><Button variant="primary"><FilePlus2 /> New rental quote</Button></>}
            />
            <Card><CardContent className="space-y-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <div className="grid grid-cols-3 gap-2 pt-2"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
            </CardContent></Card>
          </div>
        </Section>
      </div>
    </div>
  );
}
