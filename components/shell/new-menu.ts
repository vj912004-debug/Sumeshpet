/** "+ New" menu entries. Phase > 0 = screen ships in that phase. */
export type NewMenuItem = { label: string; module: string; href: string; phase: number; keywords?: string };

export const NEW_MENU: NewMenuItem[] = [
  { label: "Lead", module: "sell.lead", href: "/sell/leads", phase: 1, keywords: "enquiry" },
  { label: "Quotation", module: "sell.quotation", href: "/sell/quotations", phase: 1, keywords: "quote qtn" },
  { label: "Rental quote", module: "sell.quotation", href: "/sell/quotations", phase: 1, keywords: "rent" },
  { label: "Service call", module: "serve.call", href: "/serve/calls", phase: 2, keywords: "complaint ticket" },
  { label: "Rental booking", module: "rent.booking", href: "/rent/timeline", phase: 2 },
  { label: "Purchase order", module: "buy.po", href: "/buy/purchase-orders", phase: 3, keywords: "po" },
  { label: "Receipt", module: "money.receipt", href: "/money/receipts", phase: 3, keywords: "payment received" },
  { label: "User", module: "settings.users", href: "/settings/users?new=1", phase: 0 },
];
