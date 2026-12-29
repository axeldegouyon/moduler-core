import type { InvoiceContent } from "./content.js";
import type { Default, Json } from "../platform/database.js";

/** An invoice or a credit note. A row is never changed. */
export interface InvoiceTable {
  id: string;
  type: "INVOICE" | "CREDIT_NOTE";
  year: number;
  sequence: number;
  number: string;
  issued_on: string;
  order_id: string;
  source: string;
  reason: "ORDER" | "REFUND" | "CANCELLATION" | "CORRECTION";
  corrected_id: string | null;
  currency_code: string;
  country_code: string;
  total: number;
  content: Json<InvoiceContent>;
  issued_by: string | null;
  created_at: Default<Date>;
}

/** The last number of a year. */
export interface InvoiceSeriesTable {
  type: "INVOICE" | "CREDIT_NOTE";
  year: number;
  last_sequence: number;
}

/** The amounts of an invoice per VAT rate. */
export interface InvoiceVatLineTable {
  invoice_id: string;
  rate: number;
  net_amount: number;
  vat_amount: number;
}
