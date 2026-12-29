import { type StoreConfig, storeUrl } from "@moduler/config";
import { publicPath } from "@moduler/languages/addresses";
import { signToken, type TokenPurpose, verifyToken } from "./crypto.js";

const DAY_MS = 86_400_000;

/** Builds the links of the emails, which open a page without a password. */
export class SignedLinks {
  /** @param config The address of the store and how long its links work. @param secret Signs them. */
  constructor(
    private readonly config: Pick<StoreConfig, "identity" | "links" | "defaultLocale">,
    private readonly secret: string,
  ) {}

  /** The address of the store, without a slash at the end. */
  get storeUrl(): string {
    return storeUrl(this.config);
  }

  /** @param locale A language. @param path A page, without a slash at its start. @returns Its address. */
  address(locale: string, path: string): string {
    return `${this.storeUrl}${publicPath(this.config, locale, `/${path}`)}`;
  }

  /**
   * Build a link that opens a page for one person.
   *
   * @param locale The language of the page.
   * @param path The page.
   * @param purpose What the link gives.
   * @param subject What it is about, such as the id of an order.
   * @param days How long it works.
   * @returns The link.
   */
  link(
    locale: string,
    path: string,
    purpose: TokenPurpose,
    subject: string,
    days: number = this.config.links.orderStatusDays,
  ): string {
    // The fragment never reaches a server log or a referrer header.
    return `${this.address(locale, path)}#token=${this.sign(purpose, subject, days)}`;
  }

  /** @param purpose What it gives. @param subject What it is about. @param days How long it works. @returns The token. */
  sign(purpose: TokenPurpose, subject: string, days: number): string {
    return signToken(purpose, subject, new Date(Date.now() + days * DAY_MS), this.secret);
  }

  /** @param purpose What it should give. @param token A token that someone sent. @returns What it is about; null when it is not valid. */
  verify(purpose: TokenPurpose, token: string): string | null {
    try {
      return verifyToken(purpose, token, this.secret);
    } catch {
      return null;
    }
  }
}
