import type { Prisma, PrismaClient } from "@prisma/client";

/** Who is acting and where. Services never read request state themselves. */
export type ServiceCtx = {
  companyId: string;
  user: { id: string; name: string } | null;
  branchId: string | null;
  fyId: string;
};

export type Tx = Prisma.TransactionClient | PrismaClient;

export class BusinessError extends Error {
  fieldErrors?: Record<string, string>;
  /** e.g. duplicate warnings the user may accept */
  warnings?: string[];
  constructor(message: string, opts?: { fieldErrors?: Record<string, string>; warnings?: string[] }) {
    super(message);
    this.name = "BusinessError";
    this.fieldErrors = opts?.fieldErrors;
    this.warnings = opts?.warnings;
  }
}

export const emptyToNull = <T,>(v: T | "" | undefined): T | null => (v === "" || v === undefined ? null : v);
