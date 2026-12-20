"use client";
import * as React from "react";
import { Archive, FileText, ImageUp, Loader2, Plus, Printer, Save, Star, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Checkbox, Switch } from "@/components/ui/overlay";
import { HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { DEFAULT_PRINT, DOC_GROUPS, printWarnings, type PrintSettings } from "@/lib/print-template";
import { formatDateTime } from "@/lib/format";
import { archivePrintTemplate, savePrintTemplate, uploadPrintLogo } from "@/server/actions/platform";
import type { LogRow } from "@/server/queries/record";

type Tpl = { id: string; name: string; docGroup: string; isDefault: boolean; updatedAt: string; settings: PrintSettings };
type Draft = { id: string | null; name: string; docGroup: string; isDefault: boolean; settings: PrintSettings };

export function PrintDesigner({ templates, logs, canEdit, canCreate }: { templates: Tpl[]; logs: LogRow[]; canEdit: boolean; canCreate: boolean }) {
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const open = (t: Tpl) => setDraft({ id: t.id, name: t.name, docGroup: t.docGroup, isDefault: t.isDefault, settings: t.settings });
  const create = (group: string) => {
    const base = templates.find((t) => t.isDefault)?.settings ?? DEFAULT_PRINT;
    setDraft({ id: null, name: `${DOC_GROUPS[group]?.label ?? group} format`, docGroup: group, isDefault: !templates.some((t) => t.docGroup === group), settings: { ...base } });
  };

  if (draft) return <Editor key={draft.id ?? `new-${draft.docGroup}`} initial={draft} canSave={draft.id ? canEdit : canCreate} logs={logs.filter((l) => l.entityId === draft.id)} onClose={() => setDraft(null)} onSaved={(id) => setDraft((d) => (d ? { ...d, id } : d))} />;

  return (
    <>
      <PageHeader title="Print formats" description="Letterhead, logo, colours and footer for every PDF. Each document group has one default format; documents without a format use the built-in look." />
      <div className="grid gap-4 lg:grid-cols-3">
        {Object.entries(DOC_GROUPS).map(([key, g]) => {
          const list = templates.filter((t) => t.docGroup === key);
          return (
            <section key={key} className="flex flex-col rounded-lg border border-border bg-surface p-4" aria-labelledby={`grp-${key}`}>
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h2 id={`grp-${key}`} className="font-medium">{g.label}</h2>
                  <p className="text-xs text-muted">{g.examples}</p>
                </div>
                {canCreate && <Button size="sm" onClick={() => create(key)} aria-label={`New ${g.label} format`}><Plus /> New</Button>}
              </div>
              {list.length === 0 ? (
                <EmptyState icon={Printer} title="Built-in look" description="No format yet. PDFs use the standard letterhead." className="py-6" />
              ) : (
                <ul className="space-y-2">
                  {list.map((t) => (
                    <li key={t.id}>
                      <button type="button" onClick={() => open(t)} className="flex w-full items-center gap-3 rounded-md border border-border p-3 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent">
                        <span className="size-6 shrink-0 rounded" style={{ background: t.settings.accent }} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{t.name}</span>
                          <span className="block text-xs text-muted">Updated {formatDateTime(t.updatedAt)}</span>
                        </span>
                        {t.isDefault && <Badge tone="success">Default</Badge>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

function Editor({ initial, canSave, logs, onClose, onSaved }: { initial: Draft; canSave: boolean; logs: LogRow[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [d, setD] = React.useState(initial);
  const [draftMark, setDraftMark] = React.useState(false);
  const [preview, setPreview] = React.useState<{ url: string | null; error: string | null; loading: boolean }>({ url: null, error: null, loading: true });
  const { run, busy } = useAction();
  const s = d.settings;
  const set = <K extends keyof PrintSettings>(k: K, v: PrintSettings[K]) => setD((p) => ({ ...p, settings: { ...p.settings, [k]: v } }));
  const warnings = printWarnings(s);
  const urlRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setPreview((p) => ({ ...p, loading: true }));
      try {
        const res = await fetch("/api/settings/print/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ docGroup: d.docGroup, settings: s, draft: draftMark }), signal: ctl.signal });
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          setPreview({ url: null, error: j.error ?? "The preview could not be drawn.", loading: false });
          return;
        }
        const url = URL.createObjectURL(await res.blob());
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        setPreview({ url, error: null, loading: false });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setPreview({ url: null, error: "Could not reach the server for the preview.", loading: false });
      }
    }, 450);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [d.docGroup, s, draftMark]);
  React.useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const save = async () => {
    const r = await run(() => savePrintTemplate({ id: d.id, name: d.name, docGroup: d.docGroup, isDefault: d.isDefault, settings: s }), { success: "Print format saved" });
    if (r) {
      onSaved(r.id);
      setD((p) => ({ ...p, id: r.id }));
      r.warnings.forEach((w) => toast.warning(w));
    }
  };
  const archive = async () => {
    if (!d.id) return;
    const r = await run(() => archivePrintTemplate({ id: d.id! }), { success: "Format archived" });
    if (r !== false) onClose();
  };
  const upload = async (file: File) => {
    const fd = new FormData();
    fd.set("file", file);
    const r = await run(() => uploadPrintLogo(fd), { success: "Logo uploaded", refresh: false });
    if (r) set("logoKey", r.key);
  };

  return (
    <>
      <PageHeader
        title={d.id ? d.name : "New print format"}
        description={`${DOC_GROUPS[d.docGroup]?.label}: ${DOC_GROUPS[d.docGroup]?.examples}`}
        actions={
          <div className="flex gap-2">
            <Button onClick={onClose}><X /> Close</Button>
            {d.id && canSave && <Button onClick={archive} disabled={busy}><Archive /> Archive</Button>}
            {canSave && <Button variant="primary" onClick={save} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>}
          </div>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(320px,420px)_1fr]">
        <fieldset disabled={!canSave} className="space-y-6">
          <section className="space-y-3">
            <SectionTitle>Format</SectionTitle>
            <Field label="Name" required><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={d.isDefault} onCheckedChange={(v) => setD({ ...d, isDefault: v === true })} /> <Star className="size-4 text-muted" aria-hidden /> Default for {DOC_GROUPS[d.docGroup]?.label.toLowerCase()}</label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Layout"><NativeSelect value={s.layout} onChange={(e) => set("layout", e.target.value as PrintSettings["layout"])}><option value="classic">Classic (logo left)</option><option value="centered">Centred</option></NativeSelect></Field>
              <Field label="Paper"><NativeSelect value={s.paper} onChange={(e) => set("paper", e.target.value as PrintSettings["paper"])}><option value="A4">A4</option><option value="LETTER">Letter</option></NativeSelect></Field>
            </div>
          </section>

          <section className="space-y-3">
            <SectionTitle>Logo & heading</SectionTitle>
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2 focus-within:outline-2 focus-within:outline-accent">
                <ImageUp className="size-4" aria-hidden /> {s.logoKey ? "Replace logo" : "Upload logo"}
                <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
              </label>
              {s.logoKey && <Button size="sm" onClick={() => set("logoKey", null)}>Remove</Button>}
            </div>
            <p className="text-xs text-muted">PNG or JPEG, up to 1 MB. A wide logo on a white or transparent background prints best.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Logo width (pt)"><Input type="number" min={30} max={200} value={s.logoWidth} onChange={(e) => set("logoWidth", Number(e.target.value))} /></Field>
              <Field label="Company name size"><Input type="number" min={9} max={22} value={s.companyNameSize} onChange={(e) => set("companyNameSize", Number(e.target.value))} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={s.showMark} onCheckedChange={(v) => set("showMark", v === true)} /> Show the SP mark when there is no logo</label>
            <Field label="Tagline"><Input value={s.tagline} maxLength={120} onChange={(e) => set("tagline", e.target.value)} placeholder="Transformer oil filtration since 1995" /></Field>
            <Field label="Extra header lines" hint="Up to 4 lines, e.g. works address or ISO number.">
              <Textarea rows={3} value={s.headerLines.join("\n")} onChange={(e) => set("headerLines", e.target.value.split("\n").slice(0, 4))} />
            </Field>
            <Toggle label="Contact line (phone, e-mail, website)" checked={s.showContactLine} onChange={(v) => set("showContactLine", v)} />
            <Toggle label="GSTIN, PAN and CIN" checked={s.showTaxIds} onChange={(v) => set("showTaxIds", v)} />
          </section>

          <section className="space-y-3">
            <SectionTitle>Colours & type</SectionTitle>
            <div className="grid grid-cols-3 gap-3">
              <ColorField label="Accent" value={s.accent} onChange={(v) => set("accent", v)} />
              <ColorField label="Text" value={s.ink} onChange={(v) => set("ink", v)} />
              <ColorField label="Table heading" value={s.tableHeaderFill} onChange={(v) => set("tableHeaderFill", v)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Text size (pt)"><Input type="number" step={0.5} min={7} max={11} value={s.fontSize} onChange={(e) => set("fontSize", Number(e.target.value))} /></Field>
              <Field label="Page margin (pt)"><Input type="number" min={18} max={60} value={s.margin} onChange={(e) => set("margin", Number(e.target.value))} /></Field>
            </div>
          </section>

          <section className="space-y-3">
            <SectionTitle>Footer</SectionTitle>
            <Toggle label="Bank details (sales documents)" checked={s.showBankDetails} onChange={(v) => set("showBankDetails", v)} />
            <Toggle label="Signature block" checked={s.showSignature} onChange={(v) => set("showSignature", v)} />
            {s.showSignature && <Field label="Signature label"><Input value={s.signatureLabel} maxLength={60} onChange={(e) => set("signatureLabel", e.target.value)} /></Field>}
            <Field label="Footer text"><Textarea rows={2} maxLength={200} value={s.footerText} onChange={(e) => set("footerText", e.target.value)} placeholder="Subject to Vadodara jurisdiction." /></Field>
            <Toggle label="Page numbers" checked={s.showPageNumbers} onChange={(v) => set("showPageNumbers", v)} />
            <Toggle label="DRAFT watermark on unapproved documents" checked={s.watermarkDrafts} onChange={(v) => set("watermarkDrafts", v)} />
          </section>

          {d.id && (
            <section className="space-y-2">
              <SectionTitle>History</SectionTitle>
              <HistoryList logs={logs} />
            </section>
          )}
        </fieldset>

        <section className="space-y-3 xl:sticky xl:top-4 xl:self-start" aria-label="Live preview">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-medium"><FileText className="size-4" aria-hidden /> Live preview {preview.loading && <Loader2 className="size-4 animate-spin text-muted" aria-label="Updating" />}</h2>
            <label className="flex items-center gap-2 text-sm"><Switch checked={draftMark} onCheckedChange={setDraftMark} aria-label="Preview as draft" /> Preview as draft</label>
          </div>
          {warnings.length > 0 && (
            <ul className="space-y-1 rounded-md border border-accent/40 bg-accent-soft p-3 text-sm text-accent-text" role="status">
              {warnings.map((w) => <li key={w} className="flex gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{w}</li>)}
            </ul>
          )}
          <div className="h-[75vh] overflow-hidden rounded-lg border border-border bg-surface-2">
            {preview.error ? (
              <EmptyState icon={FileText} title="No preview" description={preview.error} className="h-full" />
            ) : preview.url ? (
              <iframe title="Print preview" src={`${preview.url}#toolbar=0&view=FitH`} className="size-full" data-testid="print-preview" />
            ) : (
              <div className="grid h-full place-items-center text-sm text-muted"><Loader2 className="size-5 animate-spin" aria-label="Loading preview" /></div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Switch checked={checked} onCheckedChange={onChange} aria-label={label} /></label>;
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = React.useState(value);
  React.useEffect(() => setText(value), [value]);
  return (
    <Field label={label}>
      <div className="flex items-center gap-1.5">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} aria-label={`${label} colour picker`} className="size-8 shrink-0 cursor-pointer rounded border border-border bg-transparent" />
        <Input value={text} maxLength={7} className="font-mono text-xs" onChange={(e) => { setText(e.target.value); if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) onChange(e.target.value.toUpperCase()); }} aria-label={`${label} hex`} />
      </div>
    </Field>
  );
}
