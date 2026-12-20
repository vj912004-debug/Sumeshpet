"use client";
import * as React from "react";
import { Send, Sparkles, Save } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { StatTile } from "@/components/ui/stat-tile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { NativeSelect, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/overlay";
import { useAction } from "@/components/ui/use-action";
import { saveBriefingSchedule, sendBriefingNow, refreshBriefingNote } from "@/server/actions/ai";
import type { BriefingFacts } from "@/server/ai/briefing";
import { formatINRCompact, formatDateTime } from "@/lib/format";

type Schedule = { isActive: boolean; hour: number; recipients: string; lastRunAt: string | null; lastStatus: string | null; nextRunAt: string | null };

export function BriefingView({ text, facts, aiReady, canEdit, schedule }: { text: string; facts: BriefingFacts; aiReady: boolean; canEdit: boolean; schedule: Schedule | null }) {
  const { run, busy, errors } = useAction();
  const [body, setBody] = React.useState(text);
  const [note, setNote] = React.useState<string | null>(null);
  const [isActive, setActive] = React.useState(schedule?.isActive ?? false);
  const [hour, setHour] = React.useState(String(schedule?.hour ?? 8));
  const [recipients, setRecipients] = React.useState(schedule?.recipients ?? "");
  React.useEffect(() => setBody(text), [text]);

  const tiles: { label: string; value: string; tone?: "neutral" | "attention" | "danger" | "success" }[] = [
    { label: "Orders won (yday + today)", value: String(facts.ordersWon.length), tone: facts.ordersWon.length ? "success" : "neutral" },
    { label: "Receivables overdue", value: formatINRCompact(facts.overdue), tone: Number(facts.overdue) > 0 ? "danger" : "neutral" },
    { label: "Machines on rent / idle", value: `${facts.fleet.onRent} / ${facts.fleet.idle}` },
    { label: "Service calls past SLA", value: String(facts.slaBreached.length), tone: facts.slaBreached.length ? "attention" : "neutral" },
  ];

  return (
    <>
      <PageHeader
        title="Owner briefing"
        description="A daily summary of orders won, dues, the fleet and service. Figures come straight from the books; the assistant only adds a short note. It is sent only on the schedule you save here, or when you click Send now."
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{tiles.map((t) => <StatTile key={t.label} label={t.label} value={t.value} tone={t.tone} />)}</div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_360px]">
        <section className="rounded-lg border border-border bg-surface p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Today&apos;s briefing</h2>
            <Button
              size="sm" variant="outline" disabled={busy || !aiReady} title={aiReady ? undefined : "Set up Claude (ANTHROPIC_API_KEY and AI_MODEL) for the AI note"}
              onClick={async () => { const r = await run(() => refreshBriefingNote()); if (r) { setBody(r.text); setNote(r.note); } }}
            >
              <Sparkles /> {aiReady ? "Add AI note" : "AI note needs Claude"}
            </Button>
          </div>
          {note && <Badge tone="info" className="mb-2">AI-drafted note</Badge>}
          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed" data-testid="briefing-text">{body}</pre>
        </section>
        <section className="space-y-3 rounded-lg border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold">Daily delivery</h2>
          {!canEdit && <p className="text-sm text-muted">Only the owner can change who gets the briefing.</p>}
          <label className="flex items-center justify-between gap-2 text-sm">
            Send every day
            <Switch checked={isActive} onCheckedChange={setActive} disabled={!canEdit} aria-label="Send every day" />
          </label>
          <Field label="At" htmlFor="br-hour">
            <NativeSelect id="br-hour" value={hour} onChange={(e) => setHour(e.target.value)} disabled={!canEdit}>
              {Array.from({ length: 18 }, (_, i) => i + 5).map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00 IST</option>)}
            </NativeSelect>
          </Field>
          <Field label="Recipients" htmlFor="br-to" error={errors.recipients} hint="E-mail addresses or WhatsApp mobile numbers, separated by commas.">
            <Textarea id="br-to" rows={3} value={recipients} onChange={(e) => setRecipients(e.target.value)} disabled={!canEdit} />
          </Field>
          {schedule && (
            <p className="text-xs text-muted">
              {schedule.lastRunAt ? <>Last sent {formatDateTime(schedule.lastRunAt)} · {schedule.lastStatus ?? "—"}. </> : "Not sent yet. "}
              {schedule.isActive && schedule.nextRunAt ? <>Next {formatDateTime(schedule.nextRunAt)}.</> : null}
            </p>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy} onClick={() => run(() => saveBriefingSchedule({ isActive, hour, recipients }), { success: "Briefing schedule saved", refresh: true })}><Save /> Save</Button>
              <Button variant="outline" disabled={busy || !schedule?.recipients} onClick={() => run(() => sendBriefingNow(), { success: (d) => (d?.status === "OK" ? "Briefing sent" : "Briefing queued with problems: see Messaging"), refresh: true })}><Send /> Send now</Button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
