"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { signIn } from "@/lib/auth-client";
import { loginSchema } from "@/lib/schemas/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

type Values = z.infer<typeof loginSchema>;

export function LoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });

  const onSubmit = async (v: Values) => {
    setError(null);
    const res = await signIn.email({ email: v.email, password: v.password });
    if (res.error) {
      setError(res.error.status === 401 ? "Email or password is incorrect, or the account is inactive." : (res.error.message ?? "Could not sign in. Please try again."));
      return;
    }
    const dest = next && next.startsWith("/") && !next.startsWith("//") ? next : "/today";
    router.push(dest);
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="mt-6 flex flex-col gap-4" noValidate>
      <Field label="Email" htmlFor="email" error={formState.errors.email?.message}>
        <Input id="email" type="email" autoComplete="username" autoFocus aria-invalid={!!formState.errors.email} {...register("email")} />
      </Field>
      <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
        <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!formState.errors.password} {...register("password")} />
      </Field>
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" variant="primary" size="lg" disabled={formState.isSubmitting}>
        {formState.isSubmitting && <Loader2 className="animate-spin" />} Sign in
      </Button>
      <p className="rounded-md border border-dashed border-border-strong p-3 text-xs text-muted">
        Demo: <span className="font-mono">owner@demo.sumesh.local</span> / <span className="font-mono">Demo@1234</span>
        <br />Other roles: sales@, accounts@, technician@, rental@ … same password.
      </p>
    </form>
  );
}
