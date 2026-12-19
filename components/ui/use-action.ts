"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

type Result<T> = { ok: true; data?: T } | { ok: false; error: string; fieldErrors?: Record<string, string>; warnings?: string[] };

/**
 * Run a server action with the app's standard feedback: a busy flag, a toast
 * for success or the plain-language error, field errors for the form, and a
 * refresh of the server components on success.
 */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const run = React.useCallback(
    async <T,>(fn: () => Promise<Result<T>>, opts: { success?: string | ((d: T | undefined) => string); refresh?: boolean } = {}): Promise<T | undefined | false> => {
      setBusy(true);
      setErrors({});
      try {
        const r = await fn();
        if (!r.ok) {
          setErrors(r.fieldErrors ?? {});
          toast.error(r.error);
          return false;
        }
        if (opts.success) toast.success(typeof opts.success === "function" ? opts.success(r.data) : opts.success);
        if (opts.refresh !== false) router.refresh();
        return r.data;
      } catch {
        toast.error("Could not reach the server. Check your connection and try again.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [router],
  );
  return { run, busy, errors, setErrors };
}
