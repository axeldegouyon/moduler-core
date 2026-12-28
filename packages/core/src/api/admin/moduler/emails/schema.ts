import { EMAIL_TEMPLATES } from "@moduler/config";
import { z } from "@medusajs/framework/zod";

export const templateSchema = z.enum(EMAIL_TEMPLATES);

/** When the words the operator opened were saved, so that nobody undoes the work of another. */
const openedAt = z.iso.datetime().nullable();

/** The words of an email in one language, as the editor sends them. */
export const wordsSchema = z.strictObject({
  locale: z.string().max(20),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10_000),
  action: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .transform((label) => label || null),
});

export const saveSchema = wordsSchema.extend({ updated_at: openedAt });

export const resetSchema = z.strictObject({
  locale: z.string().max(20),
  updated_at: openedAt,
});
