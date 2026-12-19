/** "+ New" menu entries. Phase > 0 = screen ships in that phase. */
export type NewMenuItem = { label: string; module: string; href: string; phase: number; keywords?: string };

export const NEW_MENU: NewMenuItem[] = [
  { label: "Lead", module: "sell.lead", href: "/sell/leads?new=1", phase: 1, keywords: "enquiry indiamart" },
  { label: "Quotation", module: "sell.quotation", href: "/sell/quotations/new", phase: 1, keywords: "quote qtn offer machine" },
  { label: "Customer", module: "master.customer", href: "/sell/customers?new=1", phase: 1, keywords: "party gstin" },
  { label: "Item", module: "master.item", href: "/buy/items?new=1", phase: 1, keywords: "product spare hsn" },
  { label: "Vendor", module: "master.vendor", href: "/buy/vendors?new=1", phase: 1, keywords: "supplier" },
  { label: "Service call", module: "serve.call", href: "/serve/calls?new=1", phase: 2, keywords: "complaint ticket breakdown" },
  { label: "Rental contract", module: "rent.contract", href: "/rent/contracts/new", phase: 2, keywords: "hire booking machine rc" },
  { label: "Lab report", module: "serve.lab", href: "/serve/lab?new=1", phase: 2, keywords: "oil test bdv ppm tan" },
  { label: "Equipment", module: "serve.equipment", href: "/serve/equipment?new=1", phase: 2, keywords: "transformer machine qr" },
  { label: "AMC", module: "serve.amc", href: "/serve/amc?new=1", phase: 2, keywords: "annual maintenance contract" },
  { label: "Expense claim", module: "serve.expense", href: "/serve/expenses?new=1", phase: 2, keywords: "travel claim reimbursement" },
  { label: "Purchase order", module: "buy.po", href: "/buy/purchase-orders", phase: 3, keywords: "po" },
  { label: "Receipt", module: "money.receipt", href: "/money/receipts", phase: 3, keywords: "payment received" },
  { label: "User", module: "settings.users", href: "/settings/users?new=1", phase: 0 },
];
