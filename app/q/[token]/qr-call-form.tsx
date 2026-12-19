"use client";
import * as React from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

export function QrCallForm({ token }: { token: string }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [ref, setRef] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/public/qr-call", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name: f.get("name"), phone: String(f.get("phone") ?? "").replace(/\D/g, "").slice(-10), description: f.get("description"), website: f.get("website") || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setError(j.error ?? "Something went wrong. Please call us.");
      else setRef(j.ref);
    } catch {
      setError("No connection. Please check your network or call us.");
    } finally {
      setBusy(false);
    }
  }

  if (ref) {
    return (
      <section className="rounded-lg border border-success/40 bg-success-soft p-5" role="status">
        <CheckCircle2 className="size-6 text-success" />
        <h2 className="mt-2 font-semibold">Request received</h2>
        <p className="mt-1 text-sm">Your reference is <span className="font-mono font-semibold">{ref}</span>. Our service team will call you shortly.</p>
      </section>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <h2 className="font-semibold">Tell us what is wrong</h2>
      <Field label="Your name" htmlFor="qr-name" required><Input id="qr-name" name="name" required minLength={2} maxLength={80} autoComplete="name" /></Field>
      <Field label="Mobile number" htmlFor="qr-phone" required><Input id="qr-phone" name="phone" required inputMode="tel" autoComplete="tel" placeholder="10-digit mobile" /></Field>
      <Field label="Problem" htmlFor="qr-desc" required><Textarea id="qr-desc" name="description" required minLength={5} maxLength={1000} rows={4} placeholder="e.g. Machine tripped, vacuum not building, oil leak at pump" /></Field>
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Send request</Button>
    </form>
  );
}
