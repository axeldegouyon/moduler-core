"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  publicPath,
  regionOf,
  type Text,
  type Translate,
  translator,
} from "@moduler/contracts/browser";
import type { MessageKey } from "../i18n/index.js";
import type { PublicConfig } from "../data/public-config.js";
import type { Cart, Choices } from "@moduler/contracts/shop";
import { formatDate, formatPrice } from "./format.js";
import { track } from "../tracking/track.js";
import { storeApi } from "./api.js";

/**
 * Loads the browser part of a module: the file `src/browser` of its folder in `local/modules/`. Only the
 * application can, because its bundler finds the folders.
 */
export type ModuleLoader = (
  folder: string,
) => Promise<{ default: unknown; confirmPayment?: unknown }>;

interface AddInput {
  variantId: string;
  quantity?: number;
  /** What was chosen for the modules, by their name. */
  choices?: Choices;
  /** Whether it is bought alone, at once: the cart waits until the customer is back in the shop. */
  buyNow?: boolean;
}

interface CartActions {
  cart: Cart | null;
  /** False until the first answer of the server. */
  isReady: boolean;
  isSignedIn: boolean;
  itemCount: number;
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
  /** Replace the cart after an action that returned a new one. */
  setCart: (cart: Cart | null) => void;
  refresh: () => Promise<Cart | null>;
  /** Give back the cart that a product bought at once has put aside, if there is one. */
  takeKept: () => Promise<void>;
  /** Add a product, and show the cart unless it is bought at once. */
  add: (input: AddInput) => Promise<void>;
  /** Change a quantity; zero removes the item. */
  change: (itemId: string, quantity: number) => Promise<void>;
  /** Apply a code, or remove it when it is empty. Returns why it was refused, or null. */
  applyCode: (code: string) => Promise<string | null>;
}

export interface StoreContextValue<Own extends string = never> {
  config: PublicConfig;
  locale: string;
  region: PublicConfig["regions"][number];
  t: Translate<MessageKey | Own>;
  /** Write a price in the reader's way. */
  money: (amount: number, currency?: string) => string;
  date: (value: string, withYear?: boolean) => string;
  /** Build the address of a page in the current language. */
  href: (path: string) => string;
  loadModule: ModuleLoader;
  /** The version of the cookie policy visitors agree to. */
  policyVersion: string;
}

const StoreContext = createContext<StoreContextValue | null>(null);
const CartContext = createContext<CartActions | null>(null);

/**
 * Give every component the store's public config, texts and cart.
 *
 * @param props The config, the locale, its texts, and what loads the modules.
 */
export function StoreProvider(props: {
  config: PublicConfig;
  locale: string;
  /** The texts of the storefront and of the modules, in the language of the page. */
  messages: Readonly<Record<string, Text>>;
  policyVersion: string;
  loadModule?: ModuleLoader;
  children: ReactNode;
}) {
  const { config, locale, messages, policyVersion, children } = props;
  const { loadModule = NO_MODULES } = props;
  const value = useMemo((): StoreContextValue => {
    const region = regionOf(config, locale);
    return {
      config,
      locale,
      region,
      t: translator(messages, locale),
      money: (amount, currency = region.currency) => formatPrice(amount, currency, locale),
      date: (day, withYear) => formatDate(day, locale, withYear),
      href: (path) => publicPath(config, locale, path),
      loadModule,
      policyVersion,
    };
  }, [config, locale, messages, loadModule, policyVersion]);
  return (
    <StoreContext.Provider value={value}>
      <CartProvider locale={locale}>{children}</CartProvider>
    </StoreContext.Provider>
  );
}

const NO_MODULES: ModuleLoader = async (folder) => {
  throw new Error(`The store has no module "${folder}"`);
};

/** Holds the cart, which the server keeps. */
function CartProvider({ locale, children }: { locale: string; children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [isReady, setReady] = useState(false);
  const [isSignedIn, setSignedIn] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const hasKept = useRef(false);
  const query = useMemo(() => ({ locale }), [locale]);

  const refresh = useCallback(async () => {
    const answer = await storeApi<{ cart: Cart | null; signed_in: boolean; has_kept?: boolean }>(
      "cart",
      { query },
    );
    hasKept.current = answer.has_kept === true;
    setCart(answer.cart);
    setSignedIn(answer.signed_in);
    setReady(true);
    return answer.cart;
  }, [query]);

  const takeKept = useCallback(async () => {
    if (!hasKept.current) return;
    hasKept.current = false;
    const answer = await storeApi<{ cart: Cart | null }>("cart/kept", { method: "POST", query });
    setCart(answer.cart);
  }, [query]);

  // An empty cart shows nothing worse than a visitor's first visit, so a failure is not shown.
  useEffect(() => void refresh().catch(() => setReady(true)), [refresh]);

  const actions = useMemo(
    (): CartActions => ({
      cart,
      isReady,
      isSignedIn,
      itemCount: cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
      isOpen,
      setOpen,
      setCart,
      refresh,
      takeKept,
      add: async ({ variantId, quantity = 1, choices, buyNow = false }) => {
        const answer = await storeApi<{ cart: Cart }>("cart/items", {
          method: "POST",
          query,
          body: { variant_id: variantId, quantity, choices, ...(buyNow && { buy_now: true }) },
        });
        setCart(answer.cart);
        if (buyNow) hasKept.current = true;
        else setOpen(true);
        track("cart.updated", cartEvent(answer.cart));
      },
      change: async (itemId, quantity) => {
        const answer = await storeApi<{ cart: Cart }>(`cart/items/${itemId}`, {
          method: "POST",
          query,
          body: { quantity },
        });
        setCart(answer.cart);
      },
      applyCode: async (code) => {
        const answer = await storeApi<{ cart: Cart | null; reason: string | null }>("cart/code", {
          method: "POST",
          query,
          body: { code },
        });
        setCart(answer.cart);
        return answer.reason;
      },
    }),
    [cart, isReady, isSignedIn, isOpen, query, refresh, takeKept],
  );
  return <CartContext.Provider value={actions}>{children}</CartContext.Provider>;
}

/** @param cart A cart. @returns The properties of its events. */
export function cartEvent(cart: Cart) {
  return {
    cart_id: cart.id,
    items: cart.items.map((item) => ({
      product_id: item.product_id,
      variant_id: item.variant_id,
      quantity: item.quantity,
      unit_price: item.unit_price,
    })),
    value: cart.total,
    currency: cart.currency,
  };
}

/**
 * Read the config of the store, its texts and its formats.
 *
 * @template Own The names of the texts of a module, for its own screens.
 * @returns Them.
 * @throws {Error} Outside `StoreProvider`.
 */
export function useStore<Own extends string = never>(): StoreContextValue<Own> {
  const value = useContext(StoreContext);
  if (!value) throw new Error("Wrap the page in <StoreProvider>");
  // The texts of the modules are there, but only a module knows their names.
  return value as unknown as StoreContextValue<Own>;
}

/**
 * Read what a module lets browsers know of its settings.
 *
 * @template Settings What its definition gives with `forBrowser`.
 * @param folder Its folder, such as `reviews`.
 * @returns It, or null while the module is off.
 */
export function useFeature<Settings extends object>(folder: string): Settings | null {
  return (useStore().config.features[folder] as Settings | undefined) ?? null;
}

/** @returns The cart and what can be done with it. @throws {Error} Outside `StoreProvider`. */
export function useCart(): CartActions {
  const value = useContext(CartContext);
  if (!value) throw new Error("Wrap the page in <StoreProvider>");
  return value;
}

/**
 * Run an effect once, even when React mounts the component twice in development.
 *
 * @param effect The effect.
 */
export function useOnce(effect: () => void): void {
  const hasRun = useRef(false);
  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;
    effect();
    // The effect is meant to run only once, whatever it reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
