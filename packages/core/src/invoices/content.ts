import type { VatAmounts } from "../platform/vat.js";

/** The seller or the buyer, as they were when the invoice was issued. */
export interface InvoiceParty {
  name: string;
  /** Its lines, in the order they are printed. */
  address: string[];
  email?: string;
  registrationNumber?: string;
  vatNumber?: string;
}

/** What is billed on one line. */
export interface InvoiceItem {
  title: string;
  isShipping?: boolean;
  quantity: number;
  /** The VAT rate, in percent. */
  rate: number;
  /** What was paid for the line, VAT included. */
  gross: number;
  /** What a promotion took off, VAT included. */
  discount: number;
}

/** What an invoice says besides its amounts. It is never written again. */
export interface InvoiceContent {
  locale: string;
  orderNumber: number;
  orderedOn: string;
  storeName: string;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  /** Where the order goes, when it is not where the buyer is. */
  deliveredTo?: InvoiceParty;
  items: InvoiceItem[];
  notes?: string;
  /** For a credit note, the invoice that it corrects. */
  corrects?: { number: string; issuedOn: string };
  /** For a credit note that an operator writes, the reason. */
  comment?: string;
}

/** An invoice or a credit note, with its amounts per rate, lowest first. */
export interface InvoiceRecord {
  id: string;
  type: "INVOICE" | "CREDIT_NOTE";
  number: string;
  issued_on: string;
  order_id: string;
  source: string;
  reason: "ORDER" | "REFUND" | "CANCELLATION" | "CORRECTION";
  corrected_id: string | null;
  currency_code: string;
  country_code: string;
  total: number;
  content: InvoiceContent;
  issued_by: string | null;
  created_at: Date;
  vat: VatAmounts[];
}
