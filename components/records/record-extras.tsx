"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Loader2, Paperclip, Trash2, Upload } from "lucide-react";
import { Timeline } from "@/components/ui/timeline";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import type { AttachmentRow, LogRow } from "@/server/queries/record";

const ACTION_TEXT: Record<string, string> = {
  create: "created this", update: "edited", status: "changed status", convert: "converted", cancel: "cancelled",
  approve: "approved", reject: "rejected", attach: "attached a file", detach: "removed a file", import: "imported", print: "printed", send: "sent", ai_draft: "drafted with the AI assistant",
};
const fmt = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v).slice(0, 60) : String(v));

export function HistoryList({ logs }: { logs: LogRow[] }) {
  if (logs.length === 0) return <p className="text-sm text-muted">No changes recorded yet.</p>;
  return (
    <Timeline
      events={logs.map((l) => {
        const entries = Object.entries(l.diff).filter(([k]) => !["updatedAt", "updatedById"].includes(k));
        return {
          id: l.id, at: l.at, who: l.who,
          what: `${ACTION_TEXT[l.action] ?? l.action}${l.action === "attach" || l.action === "detach" ? `: ${l.label ?? ""}` : ""}`,
          tone: l.action === "create" || l.action === "approve" ? "success" : l.action === "cancel" || l.action === "reject" ? "danger" : l.action === "status" ? "attention" : "neutral",
          detail: l.action !== "create" && entries.length > 0 ? (
            <div className="space-y-0.5">{entries.slice(0, 8).map(([k, [a, b]]) => <div key={k}><span className="font-mono">{k}</span>: {fmt(a)} → <b className="text-foreground">{fmt(b)}</b></div>)}{entries.length > 8 && <div>+{entries.length - 8} more</div>}</div>
          ) : undefined,
        };
      })}
    />
  );
}

const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function Attachments({ entity, entityId, items, canEdit }: { entity: string; entityId: string; items: AttachmentRow[]; canEdit: boolean }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [drag, setDrag] = React.useState(false);

  const upload = async (files: FileList | File[]) => {
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        const fd = new FormData();
        fd.set("entity", entity); fd.set("entityId", entityId); fd.set("file", f);
        const r = await fetch("/api/attachments", { method: "POST", body: fd });
        if (!r.ok) toast.error((await r.json().catch(() => ({}))).error ?? `Could not upload ${f.name}`);
        else toast.success(`Attached ${f.name}`);
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  };
  const remove = async (a: AttachmentRow) => {
    const r = await fetch(`/api/attachments/${a.id}`, { method: "DELETE" });
    if (r.ok) { toast.success(`Removed ${a.fileName}`); router.refresh(); } else toast.error("Could not remove the file.");
  };

  return (
    <div className="space-y-3">
      {canEdit && (
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(e.dataTransfer.files); }}
          className={`flex items-center justify-between gap-3 rounded-lg border border-dashed px-3 py-3 text-sm ${drag ? "border-info bg-info-soft" : "border-border-strong"}`}
        >
          <span className="text-muted">Drop files here — PDF, images, Word, Excel (up to 15 MB)</span>
          <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Upload />} Upload</Button>
          <input ref={input} type="file" multiple hidden onChange={(e) => e.target.files && void upload(e.target.files)} />
        </div>
      )}
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted"><Paperclip className="size-4" /> No files attached.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {items.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <FileText className="size-4 shrink-0 text-subtle" />
              <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">{a.fileName}</a>
              <span className="font-mono text-xs text-subtle">{kb(a.sizeBytes)} · {formatDateTime(a.createdAt)}</span>
              {canEdit && <Button variant="ghost" size="icon-sm" aria-label={`Remove ${a.fileName}`} onClick={() => void remove(a)}><Trash2 /></Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Section headings used in detail panels. */
export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle">{children}</h3>
      {action}
    </div>
  );
}

export function DL({ items, cols = 2 }: { items: [string, React.ReactNode][]; cols?: 2 | 3 }) {
  return (
    <dl className={`grid gap-x-4 gap-y-3 text-sm ${cols === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0"><dt className="text-xs text-muted">{k}</dt><dd className="truncate">{v ?? "—"}</dd></div>
      ))}
    </dl>
  );
}
