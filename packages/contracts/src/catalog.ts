import { z } from "zod";
import { text } from "./schema.js";

export const ATTRIBUTE_TYPES = ["text", "number", "boolean", "list"] as const;

/** A product attribute defined by the store, for example an ingredient list. */
export const attributeSchema = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/, "must be a lower-case key"),
  label: text,
  type: z.enum(ATTRIBUTE_TYPES),
});
export type AttributeDefinition = z.output<typeof attributeSchema>;

/**
 * Tell whether a value fits the type of a store attribute.
 *
 * @param type The attribute's type.
 * @param value The value.
 * @returns True when it fits.
 */
export function isAttributeValue(type: AttributeDefinition["type"], value: unknown): boolean {
  if (type === "list") {
    return Array.isArray(value) && value.every((entry) => typeof entry === "string");
  }
  return typeof value === (type === "text" ? "string" : type);
}

/**
 * Pick the texts of a language. `fr-BE` falls back on `fr`.
 *
 * @param translations Something in several languages.
 * @param locale The language wanted.
 * @returns The texts, or undefined when there are none.
 */
export function translationFor<T>(
  translations: Readonly<Record<string, T>>,
  locale: string,
): T | undefined {
  return translations[locale] ?? translations[locale.split("-")[0]!];
}
