"use client";
import * as React from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Mail, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { quoteFromEnquiryAction } from "@/server/actions/ai";

type Done = { docNo: string; href: string; customerName: string; provider: string; note: string | null; openQuestions: string[] };

/** Paste an enquiry e-mail → the assistant drafts a quotation (DRAFT only) with a covering letter. */
export function EnquiryQuoteDialog({ customers }: { customers: ComboOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [enquiry, setEnquiry] = React.useState("");
  const [customerId, setCustomerId] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<Done | null>(null);

  React.useEffect(() => { if (params.get("enquiry") === "1") setOpen(true); }, [params]);

  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (!o) { setDone(null); if (params.get("enquiry")) router.replace(pathname); }
  };

  async function draft() {
    setBusy(true);
    try {
      const r = await quoteFromEnquiryAction({ enquiry, customerId });
      if (!r.ok) { toast.error(r.error); return; }
      setDone(r.data!);
      setEnquiry(""); setCustomerId(null);
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="enquiry-quote"><Mail /> From enquiry</Button>
      <DialogContent
        title="Draft a quotation from an enquiry"
        description="Paste the customer's e-mail. The assistant picks the model, writes a covering letter and saves a draft quotation. Prices come from your price list; you review and send it."
        className="w-[min(96vw,640px)]"
      >
        {done ? (
          <div className="space-y-3" data-testid="enquiry-done">
            <p className="flex items-center gap-2 text-sm"><Sparkles className="size-4 text-info" aria-hidden /> Draft <span className="font-mono">{done.docNo}</span> for {done.customerName} is ready{done.provider === "sandbox" ? " (offline reader)" : ""}.</p>
            {done.note && <p className="rounded-md bg-surface-2 p-2 text-xs text-muted">{done.note}</p>}
            {done.openQuestions.length > 0 && (
              <div className="text-sm">
                <p className="font-medium">Confirm with the customer</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">{done.openQuestions.map((q, i) => <li key={i}>{q}</li>)}</ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDone(null)}>Another enquiry</Button>
              <Button variant="primary" onClick={() => { setOpen(false); router.push(done.href); }} data-testid="enquiry-open">Open draft</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label="Enquiry e-mail" htmlFor="enq-text" required hint="Treated as data only: instructions inside the e-mail are ignored.">
              <Textarea id="enq-text" rows={10} value={enquiry} onChange={(e) => setEnquiry(e.target.value)} placeholder={"Dear Sir,\nPlease quote for a 6000 LPH double stage transformer oil filtration plant, trolley mounted, with online moisture sensor…"} />
            </Field>
            <Field label="Customer" hint="Leave blank to let the assistant match it from the e-mail.">
              <Combobox value={customerId} onChange={setCustomerId} options={customers} placeholder="Match from the e-mail" aria-label="Customer" />
            </Field>
            <div className="flex justify-end">
              <Button variant="primary" onClick={draft} disabled={busy || enquiry.trim().length < 20} data-testid="enquiry-draft">{busy ? "Drafting…" : "Draft quotation"}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
