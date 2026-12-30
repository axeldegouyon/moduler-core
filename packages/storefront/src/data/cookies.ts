const DAY_S = 86_400;

/** Cookies the storefront needs to work; none is readable by scripts. */
const COOKIES = {
  cart: { name: "moduler_cart", maxAge: 30 * DAY_S },
  /** The cart that "Buy now" put aside. */
  kept: { name: "moduler_kept_cart", maxAge: 30 * DAY_S },
  /** The cart that is being paid: nothing takes its place before the bank answers. */
  paying: { name: "moduler_paying_cart", maxAge: 3_600 },
  customer: { name: "moduler_customer", maxAge: 30 * DAY_S },
  /** The cart that became the last order, for the page that thanks the customer. */
  order: { name: "moduler_order", maxAge: DAY_S },
  /** A code asked for before the cart had a product to apply it to. */
  code: { name: "moduler_code", maxAge: DAY_S },
} as const;
/** The language the visitor chose in the switcher; the browser writes it, the proxy reads it. */
export const LOCALE_COOKIE = "moduler_locale";
type OwnKey = keyof typeof COOKIES;
/** Every cookie of the storefront itself. */
export const OWN_KEYS = Object.keys(COOKIES) as OwnKey[];
/** Who is signed in to a module, by its folder. */
export type SessionKey = `session:${string}`;
export type CookieKey = OwnKey | SessionKey;

/** @param key A cookie. @returns Its name, and how long it lasts by default, in seconds. */
function cookieOf(key: CookieKey): { name: string; maxAge: number } {
  if (Object.hasOwn(COOKIES, key)) return COOKIES[key as OwnKey];
  return { name: `moduler_session_${key.slice("session:".length)}`, maxAge: DAY_S };
}

/** Reads the cookies of a request and collects those to set. */
export class CookieJar {
  readonly #values: Map<string, string>;
  readonly #changes: string[] = [];

  /** @param header The request's `cookie` header. @param isSecure Whether the store uses HTTPS. */
  constructor(
    header: string | null,
    private readonly isSecure: boolean,
  ) {
    this.#values = parseCookies(header ?? "");
  }

  /** @param key The cookie. @returns Its value, if any. */
  get(key: CookieKey): string | undefined {
    return this.#values.get(cookieOf(key).name);
  }

  /** @param name A cookie set by the browser itself. @returns Its value, if any. */
  read(name: string): string | undefined {
    return this.#values.get(name);
  }

  /**
   * Write a cookie.
   *
   * @param key The cookie.
   * @param value Its value, or null to delete it. Nothing is sent for one that is not there.
   * @param days How long it lasts, when it is not its usual time.
   */
  set(key: CookieKey, value: string | null, days?: number): void {
    const { name, maxAge: usual } = cookieOf(key);
    if (value === null && !this.#values.has(name)) return;
    const maxAge = days === undefined ? usual : days * DAY_S;
    if (value === null) this.#values.delete(name);
    else this.#values.set(name, value);
    this.#changes.push(
      [
        `${name}=${encodeURIComponent(value ?? "")}`,
        "Path=/",
        `Max-Age=${value === null ? 0 : maxAge}`,
        "HttpOnly",
        "SameSite=Lax",
        ...(this.isSecure ? ["Secure"] : []),
      ].join("; "),
    );
  }

  /** @param headers The response's headers, which receive the changes. */
  writeTo(headers: Headers): void {
    for (const change of this.#changes) headers.append("set-cookie", change);
  }
}

/**
 * Read a cookie header.
 *
 * @param header The header.
 * @returns The values by name; a malformed one is ignored.
 */
export function parseCookies(header: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const pair of header.split(";")) {
    const index = pair.indexOf("=");
    if (index < 1) continue;
    try {
      values.set(pair.slice(0, index).trim(), decodeURIComponent(pair.slice(index + 1).trim()));
    } catch {
      // A cookie that cannot be decoded is not ours.
    }
  }
  return values;
}
