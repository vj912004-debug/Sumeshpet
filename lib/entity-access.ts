/** Which permission module guards a record type (attachments, audit, PDFs). */
export const ENTITY_MODULE: Record<string, string> = {
  Customer: "master.customer",
  Item: "master.item",
  Vendor: "master.vendor",
  Lead: "sell.lead",
  QTN: "sell.quotation",
  CPO: "sell.customer-po",
  PI: "sell.proforma",
  SO: "sell.sales-order",
};
