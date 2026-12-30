import type { ByLanguage, Text } from "@moduler/contracts/browser";
import type { Account, Cart, CartItem, Product } from "@moduler/contracts/shop";
import type { ThemeContext } from "./theme/contract.js";

/** What a module adds to the shop. It has no code of its own: a build can read it anywhere. */

/** A route of the backend that the browser may call. */
export interface ShopRoute {
  /** Whose session it needs: the customer, or the people of the module, such as its affiliates. */
  session?: "customer" | "own";
  /**
   * It answers `{ token, days }`: the token opens a session of the module. The storefront keeps
   * it where no script can read it, for that many days.
   */
  isSignIn?: boolean;
  /** A public form, protected from robots. */
  isForm?: boolean;
  /** Largest body in bytes, when the usual limit is too small. */
  maxBody?: number;
}

/** What a module adds to the shop besides its pages and its slots, which are files. */
export interface ShopEntry {
  /** Its texts, by language. An operator can change none of them yet. */
  texts?: ByLanguage<Readonly<Record<string, Text>>>;
  /**
   * What the browser may ask, such as `"GET /products/:id"`: the page calls it at
   * `reviews/products/x`, and the backend answers at `/store/reviews/products/x`. Everything else
   * is refused.
   */
  routes?: Readonly<Record<string, ShopRoute>>;
}

/** A module of the store, with what it adds. */
export interface ShopModule {
  /** Its folder in `local/modules/`. */
  folder: string;
  entry: ShopEntry;
}

/**
 * Describe what a module adds to the shop. Its `src/shop/index.ts` exports the result by default.
 *
 * @param entry Its texts and its routes.
 * @returns The same description.
 */
export const defineShop = (entry: ShopEntry): ShopEntry => entry;

/**
 * The places that a theme leaves to the modules, with what each one receives. They are drawn on
 * the server, so a component can read the backend first. What must react in the browser is in
 * another file, which says `"use client"`: the context cannot go there.
 */
export interface PageSlots {
  /** Between the header and the page. */
  "layout.top": object;
  /** The end of the links of the footer: `<li>` elements. */
  "footer.links": object;
  /** Below the title of a product. */
  "product.summary": { product: Product };
  /** Above the button that buys, inside `ProductProvider`. */
  "product.options": { product: Product };
  /** Below the part where the product is bought. */
  "product.story": { productId: string };
  /** At the end of the page of a product. */
  "product.after": { productId: string };
}

/** The places that the screens of the store leave to the modules, in the browser. */
export interface ScreenSlots {
  /** On every page, for what works without being seen. */
  background: object;
  /** Below the name of a line of the cart. */
  "cart.line": { item: CartItem };
  /** Above the payments, with `useBeforePayment`. */
  "checkout.payment": { cart: Cart };
  /** On the account of a customer: a `<section>`. */
  account: { account: Account };
}

/** The names of the places in the screens; any other place is one of a page. */
export const SCREEN_SLOTS: readonly (keyof ScreenSlots)[] = [
  "background",
  "cart.line",
  "checkout.payment",
  "account",
];

/** What a module receives in a place of a page. `Own` are the names of its texts. */
export type PageSlotProps<Name extends keyof PageSlots, Own extends string = never> = {
  context: ThemeContext<Own>;
} & PageSlots[Name];

/** What a page of a module receives. */
export interface ModulePageProps<Own extends string = never> {
  context: ThemeContext<Own>;
  /** The parts of its address in brackets, such as `handle` for `r/[handle].tsx`. */
  params: Readonly<Record<string, string>>;
}

/** What the file of a page of a module exports as `page`. */
export interface ModulePageAbout<Own extends string = string> {
  /** The name of the text that is its title. */
  title: Own;
  /** Whether it is about one visitor, or opened by a link: search engines must not list it. */
  isPrivate?: boolean;
}
