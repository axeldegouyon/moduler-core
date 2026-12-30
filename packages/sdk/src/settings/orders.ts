import { z } from "zod";
import { text } from "../schema.js";

/** What a customer may send back. */
export const returnSettings = z.strictObject({
  windowDays: z.number().int().min(14, "EU law sets a 14-day minimum").default(14),
});

/** What the invoices say, besides the identity of the store. */
export const invoiceSettings = z.strictObject({
  /** What the law asks for at the bottom of the document, such as a VAT exemption. */
  notes: text.max(500).optional(),
});
