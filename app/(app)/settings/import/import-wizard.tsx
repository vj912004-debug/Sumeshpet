"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, Download, FileSpreadsheet, Loader2, ShieldCheck, Upload, XCircle, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/empty-state";
import { IMPORT_SPECS, autoMap, type ImportType } from "@/lib/import-specs";
import { listImportMappings, parseImportFile, runImport, saveImportMapping, type ImportRowResult } from "@/server/actions/import";
import { cn } from "@/lib/utils";

type Step = "upload" | "map" | "review" | "done";
const STEPS: { key: Step; label: string }[] = [{ key: "upload", label: "Upload" }, { key: "map", label: "Match columns" }, { key: "review", label: "Check" }, { key: "done", label: "Import" }];
const TARGET: Record<ImportType, string> = { customers: "/sell/customers", items: "/buy/items", vendors: "/buy/vendors", openingStock: "/buy/stock", receivables: "/money/ageing", payables: "/money/ageing?tab=payables", employees: "/people/employees" };

export function ImportWizard({ allowed, initialType }: { allowed: ImportType[]; initialType?: ImportType }) {
  const [type, setType] = React.useState<ImportType | undefined>(initialType);
  const [step, setStep] = React.useState<Step>("upload");
  const [busy, setBusy] = React.useState(false);
  const [fileName, setFileName] = React.useState("");
  const [headers, setHeaders] = React.useState<string[]>([]);
  const [rows, setRows] = React.useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = React.useState<Record<string, string>>({});
  const [results, setResults] = React.useState<ImportRowResult[]>([]);
  const [importDuplicates, setImportDuplicates] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [detected, setDetected] = React.useState<ImportType | null>(null);
  const [saved, setSaved] = React.useState<{ id: string; name: string; source: string; mapping: Record<string, string> }[]>([]);
  const [mapName, setMapName] = React.useState("");

  React.useEffect(() => {
    if (!type) return;
    let live = true;
    void listImportMappings(type).then((r) => { if (live && r.ok) setSaved(r.data ?? []); });
    return () => { live = false; };
  }, [type]);

  /** Prefer a saved mapping whose columns all exist in this file; otherwise match by heading. */
  const bestMapping = (t: ImportType, hs: string[], list = saved) => {
    const fit = list.find((m) => Object.values(m.mapping).every((h) => hs.includes(h)));
    return fit ? { mapping: { ...autoMap(t, hs), ...fit.mapping }, name: fit.name } : { mapping: autoMap(t, hs), name: "" };
  };

  if (!type) return <EmptyState icon={FileSpreadsheet} title="Nothing to import" description="Your role cannot create customers, items or vendors." />;
  const spec = IMPORT_SPECS[type];

  const onFile = async (f: File) => {
    setBusy(true);
    const fd = new FormData(); fd.set("type", type); fd.set("file", f);
    const r = await parseImportFile(fd);
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    const best = bestMapping(type, r.data!.headers);
    setFileName(f.name); setHeaders(r.data!.headers); setRows(r.data!.rows); setMapping(best.mapping); setMapName(best.name);
    if (best.name) toast.info(`Using saved mapping "${best.name}"`);
    setDetected(r.data!.detected && r.data!.detected !== type && allowed.includes(r.data!.detected) ? r.data!.detected : null);
    if (r.data!.truncated) toast.warning("Only the first 5,000 rows were read. Split larger files.");
    setStep("map");
  };
  const check = async (dryRun: boolean) => {
    setBusy(true);
    const r = await runImport(type, rows, mapping, { dryRun, importDuplicates });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    setResults(r.data!.results);
    setStep(dryRun ? "review" : "done");
    if (!dryRun) toast.success(`${r.data!.results.filter((x) => x.status === "created" || x.status === "updated").length} rows imported`);
  };
  const switchType = async (t: ImportType) => {
    setType(t); setDetected(null);
    const r = await listImportMappings(t);
    const list = r.ok ? r.data ?? [] : [];
    setSaved(list);
    const best = bestMapping(t, headers, list);
    setMapping(best.mapping); setMapName(best.name);
  };
  const saveMapping = async () => {
    const r = await saveImportMapping(type, mapName, fileName, mapping);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`Mapping "${mapName}" saved for next time`);
    const l = await listImportMappings(type);
    if (l.ok) setSaved(l.data ?? []);
  };
  const count = (s: ImportRowResult["status"]) => results.filter((r) => r.status === s).length;
  const good = count("created") + count("updated") + (importDuplicates ? count("duplicate") : 0);

  return (
    <>
      <PageHeader title="Import from Excel" description="Bring masters, opening stock, bill-wise receivables and payables, and employees over from STERP or any spreadsheet. Every row passes the same checks as the forms." />
      <ol className="mb-5 flex items-center gap-2 text-sm" aria-label="Import steps">
        {STEPS.map((s, i) => {
          const idx = STEPS.findIndex((x) => x.key === step);
          return (
            <li key={s.key} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-6 bg-border" />}
              <span className={cn("flex size-6 items-center justify-center rounded-full border text-xs font-mono", i < idx ? "border-success bg-success-soft text-success" : i === idx ? "border-foreground bg-selected font-semibold" : "border-border text-subtle")}>{i + 1}</span>
              <span className={i === idx ? "font-medium" : "text-muted"} aria-current={i === idx ? "step" : undefined}>{s.label}</span>
            </li>
          );
        })}
      </ol>

      {step === "upload" && (
        <div className="max-w-2xl space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted">What are you importing?
              <NativeSelect value={type} onChange={(e) => setType(e.target.value as ImportType)} className="w-56">{allowed.map((t) => <option key={t} value={t}>{IMPORT_SPECS[t].title}</option>)}</NativeSelect>
            </label>
            <Button asChild variant="outline"><a href={`/api/import/template?type=${type}`}><Download /> Download template</a></Button>
          </div>
          <p className="text-sm text-muted">{spec.description} Columns are matched automatically — your own headings are fine.</p>
          <button type="button" onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void onFile(f); }}
            className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong bg-surface px-6 py-10 text-sm hover:border-info">
            {busy ? <Loader2 className="size-6 animate-spin text-info" /> : <Upload className="size-6 text-subtle" />}
            <span className="font-medium">Drop an .xlsx or .csv file, or click to choose</span>
            <span className="text-xs text-muted">First sheet is read · up to 5,000 rows · 10 MB</span>
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ""; }} />
        </div>
      )}

      {step === "map" && (
        <div className="max-w-3xl space-y-4">
          <p className="text-sm text-muted"><FileSpreadsheet className="mr-1 inline size-4" /><b className="text-foreground">{fileName}</b> · {rows.length.toLocaleString("en-IN")} rows · {headers.length} columns · importing <b className="text-foreground">{spec.title.toLowerCase()}</b></p>
          {detected && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-info/40 bg-info-soft px-3 py-2 text-sm" role="status">
              <AlertTriangle className="size-4 text-info" aria-hidden /> This file looks like <b>{IMPORT_SPECS[detected].title.toLowerCase()}</b>.
              <Button size="sm" className="ml-auto" onClick={() => void switchType(detected)}>Import as {IMPORT_SPECS[detected].title.toLowerCase()}</Button>
              <Button size="sm" variant="ghost" onClick={() => setDetected(null)}>Keep {spec.title.toLowerCase()}</Button>
            </div>
          )}
          {saved.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-muted">Saved mapping
              <NativeSelect className="h-8 w-64" value={saved.find((m) => m.name === mapName)?.id ?? ""} onChange={(e) => { const m = saved.find((x) => x.id === e.target.value); if (m) { setMapping({ ...autoMap(type, headers), ...Object.fromEntries(Object.entries(m.mapping).filter(([, h]) => headers.includes(h))) }); setMapName(m.name); } }}>
                <option value="">— match by heading —</option>{saved.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </NativeSelect>
            </label>
          )}
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2">Field</th><th className="px-3 py-2">Column in your file</th><th className="px-3 py-2">First row</th></tr></thead>
              <tbody>
                {spec.fields.map((f) => (
                  <tr key={f.key} className="border-t border-border">
                    <td className="px-3 py-1.5">{f.label}{f.required && <span className="text-danger"> *</span>}{f.hint && <span className="block text-xs text-subtle">{f.hint}</span>}</td>
                    <td className="px-3 py-1.5">
                      <NativeSelect aria-label={`Column for ${f.label}`} className="h-8" value={mapping[f.key] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))}>
                        <option value="">— skip —</option>{headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </NativeSelect>
                    </td>
                    <td className="max-w-56 truncate px-3 py-1.5 font-mono text-xs text-muted">{mapping[f.key] ? rows[0]?.[mapping[f.key]!] : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Mapping name" className="h-8 w-56" placeholder="Name this mapping, e.g. STERP export" value={mapName} onChange={(e) => setMapName(e.target.value)} />
            <Button size="sm" disabled={!mapName.trim()} onClick={() => void saveMapping()}>Save mapping</Button>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setStep("upload")}>Back</Button>
            <Button variant="primary" disabled={busy} onClick={() => void check(true)}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Check {rows.length.toLocaleString("en-IN")} rows</Button>
          </div>
        </div>
      )}

      {(step === "review" || step === "done") && (
        <div className="flex min-h-0 flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success"><CheckCircle2 className="size-3" /> {count("created")} {step === "done" ? "created" : "new"}</Badge>
            {count("updated") > 0 && <Badge tone="info">{count("updated")} {step === "done" ? "updated" : "will update"}</Badge>}
            {count("duplicate") > 0 && <Badge tone="attention"><AlertTriangle className="size-3" /> {count("duplicate")} possible duplicates</Badge>}
            {count("error") > 0 && <Badge tone="danger"><XCircle className="size-3" /> {count("error")} with errors</Badge>}
            <div className="ml-auto flex items-center gap-2">
              {step === "review" ? <>
                {count("duplicate") > 0 && <label className="flex items-center gap-2 text-sm text-muted"><Checkbox checked={importDuplicates} onCheckedChange={(v) => setImportDuplicates(!!v)} aria-label="Import possible duplicates too" /> Import possible duplicates too</label>}
                <Button variant="ghost" onClick={() => setStep("map")}>Back</Button>
                <Button variant="primary" disabled={busy || good === 0} onClick={() => void check(false)}>{busy && <Loader2 className="animate-spin" />} Import {good} rows</Button>
              </> : <>
                <Button variant="outline" onClick={() => { setStep("upload"); setResults([]); }}>Import another file</Button>
                <Button variant="primary" asChild><Link href={TARGET[type]}>Open {spec.title.toLowerCase()}</Link></Button>
              </>}
            </div>
          </div>
          {step === "review" && count("error") > 0 && <p className="text-sm text-muted">Rows with errors are skipped. Fix them in the file and import again — rows already imported will show as duplicates.</p>}
          <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted"><tr><th className="w-16 px-3 py-2">Row</th><th className="px-3 py-2">Record</th><th className="w-32 px-3 py-2">Result</th><th className="px-3 py-2">Details</th></tr></thead>
              <tbody>
                {[...results].sort((a, b) => (a.status === "error" ? -1 : 0) - (b.status === "error" ? -1 : 0)).map((r) => (
                  <tr key={r.row} className="border-t border-border">
                    <td className="px-3 py-1.5 font-mono text-xs">{r.row}</td>
                    <td className="max-w-72 truncate px-3 py-1.5">{r.label}</td>
                    <td className="px-3 py-1.5"><Badge tone={r.status === "error" ? "danger" : r.status === "duplicate" ? "attention" : r.status === "updated" ? "info" : "success"}>{r.status === "created" ? (step === "done" ? "Created" : "OK") : r.status === "updated" ? "Update" : r.status === "duplicate" ? "Duplicate?" : "Error"}</Badge></td>
                    <td className="px-3 py-1.5 text-xs text-muted">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
