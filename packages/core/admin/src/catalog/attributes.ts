/** What a characteristic of a product may be. */
export type Attributes = Readonly<Record<string, unknown>>;

/** @param value A characteristic. @returns It as someone types it. */
export const typedAttribute = (value: unknown): string =>
  Array.isArray(value) ? value.join(", ") : String(value ?? "");

/**
 * Read a characteristic that someone typed. It keeps the kind that it had: themes show a list and a
 * number in their own way.
 *
 * @param text What was typed.
 * @param before What it was, in this language or in the main one.
 * @returns The value.
 */
export function readAttribute(text: string, before: unknown): unknown {
  if (Array.isArray(before)) {
    return text
      .split(",")
      .map((word) => word.trim())
      .filter(Boolean);
  }
  if (typeof before === "number" && Number.isFinite(Number(text))) return Number(text);
  if (typeof before === "boolean" && ["true", "false"].includes(text)) return text === "true";
  return text;
}
