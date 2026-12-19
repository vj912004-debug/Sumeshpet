import { can, type Action, type PermissionSet } from "./permissions";
import { docModule } from "./config";

/**
 * Access to a sales document. Invoices follow the business line they bill
 * (rental → rent.billing, service → serve.call) and are also open to accounts
 * through money.invoice.
 */
export function canAccessDoc(p: PermissionSet | null | undefined, docType: string, kind: string | null | undefined, action: Action = "view"): boolean {
  return can(p, docModule(docType, kind), action) || (docType === "TI" && can(p, "money.invoice", action));
}
