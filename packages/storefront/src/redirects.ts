import { translationFor } from "@modulerjs/config";

/** An old address, as the backend lists it. */
export interface RawRedirect {
  kind: "PRODUCT" | "CATEGORY" | "PAGE";
  /** Empty when the address is the same in every language. */
  locale: string;
  from: string;
  to: string;
}

/** New addresses by old one, then by language. */
export type Addresses = ReadonlyMap<string, Readonly<Record<string, string>>>;
/** The language of an address that is the same in all of them. */
const EVERY = "*";

/**
 * Prepare the list of the old addresses.
 *
 * @param redirects The list of the backend.
 * @returns The new addresses by old one.
 */
export function toAddresses(redirects: readonly RawRedirect[]): Addresses {
  const addresses = new Map<string, Record<string, string>>();
  const add = (locale: string, from: string, to: string) =>
    addresses.set(from, { ...addresses.get(from), [locale || EVERY]: to });
  for (const { kind, locale, from, to } of redirects) {
    if (kind === "PAGE") add(locale, from, to);
    if (kind === "CATEGORY") add(locale, `categories/${from}`, `categories/${to}`);
    if (kind === "PRODUCT") {
      add(locale, `products/${from}`, `products/${to}`);
      add(locale, `bundles/${from}`, `bundles/${to}`);
    }
  }
  return addresses;
}

/**
 * Find where an address leads now.
 *
 * @param addresses The old addresses.
 * @param locales The languages of the store.
 * @param pathname The address, with its language.
 * @returns The new address, or null when it has not changed.
 */
export function movedTo(
  addresses: Addresses,
  locales: readonly string[],
  pathname: string,
): string | null {
  const [, locale = "", ...parts] = pathname.split("/");
  if (!locales.includes(locale)) return null;
  // `/categories/lamps/page/2` follows `/categories/lamps`.
  for (let length = parts.length; length > 0; length -= 1) {
    const known = addresses.get(parts.slice(0, length).join("/"));
    const to = known && (known[EVERY] ?? translationFor(known, locale));
    if (to) return `/${[locale, to, ...parts.slice(length)].join("/")}`;
  }
  return null;
}
