"use client";
import * as React from "react";
import { FileDown, Loader2, Mail, MessageCircle, Send, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { sendDefaults, sendDocument } from "@/server/actions/messaging";

type Kind = "doc" | "tc" | "lab" | "site";
type Defaults = { email: string; phone: string; name: string; subject: string; emailBody: string; whatsappBody: string; label: string; missing: string[] };

/**
 * Send a document to the customer from inside the ERP: e-mail with the PDF attached,
 * or WhatsApp with a signed 14-day link. Every send is logged in Settings → Messaging.
 */
export function SendDocumentDialog({ open, onOpenChange, kind, id, pdfHref, onSent }: { open: boolean; onOpenChange: (o: boolean) => void; kind: Kind; id: string; pdfHref: string; onSent?: () => void }) {
  const router = useRouter();
  const [d, setD] = React.useState<Defaults | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [channel, setChannel] = React.useState<"EMAIL" | "WHATSAPP">("EMAIL");
  const [f, setF] = React.useState({ email: "", phone: "", subject: "", emailBody: "", whatsappBody: "" });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (!open) return;
    setD(null); setLoadError(null); setErr({});
    void sendDefaults({ kind, id }).then((r) => {
      if (!r.ok || !r.data) return setLoadError(r.ok ? "Could not load the document." : r.error);
      const x = r.data;
      setD(x);
      setF({ email: x.email, phone: x.phone, subject: x.subject, emailBody: x.emailBody, whatsappBody: x.whatsappBody });
      setChannel(!x.email && x.phone ? "WHATSAPP" : "EMAIL");
    }).catch(() => setLoadError("Could not reach the server."));
  }, [open, kind, id]);

  const send = async () => {
    setBusy(true); setErr({});
    try {
      const r = await sendDocument(channel === "EMAIL"
        ? { kind, id, channel, to: f.email, toName: d?.name, subject: f.subject, body: f.emailBody }
        : { kind, id, channel, to: f.phone, toName: d?.name, body: f.whatsappBody });
      if (!r.ok) { setErr(r.fieldErrors ?? {}); toast.error(r.error); return; }
      const st = r.data ?? { status: "QUEUED", error: null };
      if (st.status === "SENT") toast.success(channel === "EMAIL" ? "E-mail sent with the PDF" : "WhatsApp message sent");
      else toast.warning(`Not sent yet (${st.status.toLowerCase()})${st.error ? `: ${st.error}` : ""}. It will retry; see Settings → Messaging.`);
      onOpenChange(false);
      onSent?.();
      router.refresh();
    } catch {
      toast.error("Could not reach the server. Check your connection and try again.");
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={d ? `Send ${d.label}` : "Send document"} description={d?.name ? `To ${d.name}` : undefined} className="w-[min(96vw,620px)]">
        {loadError ? (
          <div className="space-y-3">
            <p className="flex gap-2 text-sm text-danger" role="alert"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{loadError}</p>
            <div className="flex justify-end"><Button onClick={() => onOpenChange(false)}>Close</Button></div>
          </div>
        ) : !d ? (
          <div className="grid h-40 place-items-center"><Loader2 className="size-5 animate-spin text-muted" aria-label="Loading" /></div>
        ) : (
          <div className="space-y-4">
            <Tabs value={channel} onValueChange={(v) => setChannel(v as "EMAIL" | "WHATSAPP")}>
              <TabsList>
                <TabsTrigger value="EMAIL"><Mail className="size-4" aria-hidden /> E-mail</TabsTrigger>
                <TabsTrigger value="WHATSAPP"><MessageCircle className="size-4" aria-hidden /> WhatsApp</TabsTrigger>
              </TabsList>
              <TabsContent value="EMAIL" className="space-y-3 pt-3">
                <Field label="To" error={err.to} required><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="customer@example.com" /></Field>
                <Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
                <Field label="Message"><Textarea rows={8} value={f.emailBody} onChange={(e) => setF({ ...f, emailBody: e.target.value })} /></Field>
                <p className="text-xs text-muted">The PDF is attached. The message also carries a link that works for 14 days.</p>
              </TabsContent>
              <TabsContent value="WHATSAPP" className="space-y-3 pt-3">
                <Field label="Mobile" error={err.to} required><Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="98xxxxxxxx" /></Field>
                <Field label="Message"><Textarea rows={7} value={f.whatsappBody} onChange={(e) => setF({ ...f, whatsappBody: e.target.value })} /></Field>
                <p className="text-xs text-muted">WhatsApp carries a secure link to the PDF that works for 14 days.</p>
              </TabsContent>
            </Tabs>
            {d.missing.length > 0 && <p className="text-xs text-accent-text">Template placeholders without a value: {d.missing.join(", ")}. Edit the message before sending.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="ghost" asChild><a href={`${pdfHref}${pdfHref.includes("?") ? "&" : "?"}download=1`}><FileDown /> Download PDF</a></Button>
              <div className="flex gap-2">
                <Button onClick={() => onOpenChange(false)}>Cancel</Button>
                <Button variant="primary" disabled={busy || (channel === "EMAIL" ? !f.email : !f.phone)} onClick={() => void send()}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Send</Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
