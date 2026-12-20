"use client";
import * as React from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { changePassword } from "@/lib/auth-client";
import { Card, PortalTitle } from "./portal-ui";

export function PortalAccount({ name, email, customerName }: { name: string; email: string; customerName: string }) {
  const [v, setV] = React.useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<Record<string, string>>({});
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (v.next.length < 8) fe.next = "At least 8 characters.";
    if (v.next !== v.confirm) fe.confirm = "Does not match.";
    setErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    const r = await changePassword({ currentPassword: v.current, newPassword: v.next, revokeOtherSessions: true });
    setBusy(false);
    if (r.error) { setErr({ current: "Current password is incorrect." }); toast.error("Password not changed."); return; }
    setV({ current: "", next: "", confirm: "" });
    toast.success("Password changed.");
  };
  return (
    <>
      <PortalTitle title="Account" sub={`${name} · ${email} · ${customerName}`} />
      <Card title="Change password" className="max-w-md">
        <form className="space-y-3" onSubmit={submit} noValidate>
          <Field label="Current password" htmlFor="pw-cur" error={err.current}><Input id="pw-cur" type="password" autoComplete="current-password" value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} /></Field>
          <Field label="New password" htmlFor="pw-new" error={err.next} hint="At least 8 characters"><Input id="pw-new" type="password" autoComplete="new-password" value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} /></Field>
          <Field label="Repeat new password" htmlFor="pw-rep" error={err.confirm}><Input id="pw-rep" type="password" autoComplete="new-password" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} /></Field>
          <Button type="submit" variant="primary" disabled={busy || !v.current || !v.next}>{busy && <Loader2 className="animate-spin" />}Change password</Button>
        </form>
      </Card>
      <p className="mt-4 max-w-md text-xs text-muted">To add or remove people from your company on this portal, ask your contact at Sumesh Petroleum.</p>
    </>
  );
}
