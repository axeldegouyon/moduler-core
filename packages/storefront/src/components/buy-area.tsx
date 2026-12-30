"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { storeApi } from "../client/api.js";
import { ErrorMessage, useTask } from "../client/form.js";
import { useCart, useOnce, useStore } from "../client/store.js";
import type {
  Choices,
  DeliveryMethod,
  ProductPrice,
  Product,
  Variant,
} from "@moduler/contracts/shop";
import { countryIn, countryOf } from "@moduler/contracts/browser";
import { track } from "../tracking/track.js";
import { Price } from "./price.js";

interface Selection {
  product: Product;
  variant: Variant | null;
  options: Record<string, string>;
  choose: (option: string, value: string) => void;
  quantity: number;
  setQuantity: (quantity: number) => void;
  /** @param module A module. @param choice What is chosen for it; null for nothing. */
  setChoice: (module: string, choice: ModuleChoice | null) => void;
  /** What the cart receives for the modules, by their name. */
  choices: Choices;
  /** Whether a module still waits for something, such as a customer who signs in. */
  isBlocked: boolean;
  /** The price of one unit for the chosen quantity and what is chosen for the modules. */
  unitPrice: ProductPrice | null;
}

/** What the customer chooses for a module, such as how often they receive the product. */
export interface ModuleChoice {
  /** What the module receives with the line of the cart. */
  value: unknown;
  /** Writes the price of a unit as the module changes it. The backend has the last word. */
  priceOf?: (price: ProductPrice) => ProductPrice;
  /** Whether the product cannot go in the cart like this yet. The module says why. */
  isBlocked?: boolean;
}

const SelectionContext = createContext<Selection | null>(null);

/** @returns What is chosen on the product page. @throws {Error} Outside `ProductProvider`. */
export function useSelection(): Selection {
  const value = useContext(SelectionContext);
  if (!value) throw new Error("Wrap the product page in <ProductProvider>");
  return value;
}

/**
 * Shares the chosen variant and quantity between the parts of a product page. The page can be a
 * few minutes old, so the stock is asked again when it opens.
 */
export function ProductProvider(props: { product: Product; children: ReactNode }) {
  const { children } = props;
  const product = useLiveStock(props.product);
  const first = product.variants.find((variant) => variant.inStock) ?? product.variants[0];
  const [options, setOptions] = useState<Record<string, string>>(first?.options ?? {});
  const [quantity, setQuantity] = useState(1);
  const [chosen, setChosen] = useState<Readonly<Record<string, ModuleChoice>>>({});

  useOnce(() =>
    track("product.viewed", {
      product_id: product.id,
      handle: product.handle,
      ...(product.price && { value: product.price.amount, currency: product.price.currency }),
    }),
  );

  const setChoice = useCallback((module: string, choice: ModuleChoice | null) => {
    setChosen(({ [module]: _former, ...others }) =>
      choice ? { ...others, [module]: choice } : others,
    );
  }, []);
  const value = useMemo((): Selection => {
    const variant =
      product.variants.find((candidate) =>
        Object.entries(candidate.options).every(([title, choice]) => options[title] === choice),
      ) ?? null;
    const price = variant && unitPrice(variant, quantity);
    const all = Object.entries(chosen);
    return {
      product,
      variant,
      options,
      choose: (option, choice) => setOptions({ ...options, [option]: choice }),
      quantity,
      setQuantity,
      setChoice,
      choices: Object.fromEntries(all.map(([module, { value }]) => [module, value])),
      isBlocked: all.some(([, choice]) => choice.isBlocked),
      unitPrice: price && all.reduce((last, [, { priceOf }]) => priceOf?.(last) ?? last, price),
    };
  }, [product, options, quantity, chosen, setChoice]);
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

/** @param product The product of the page. @returns It, with its stock of now once it is known. */
function useLiveStock(product: Product): Product {
  const [stock, setStock] = useState<Readonly<Record<string, boolean>>>({});
  const { id } = product;
  useEffect(() => {
    let isCurrent = true;
    storeApi<{ in_stock: Record<string, boolean> }>(`products/${id}/stock`)
      .then((answer) => isCurrent && setStock(answer.in_stock))
      // The stock of the page is good enough: the cart checks it again.
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [id]);
  return useMemo(() => {
    const isSame = product.variants.every(
      (variant) => (stock[variant.id] ?? variant.inStock) === variant.inStock,
    );
    if (isSame) return product;
    const variants = product.variants.map((variant) => ({
      ...variant,
      inStock: stock[variant.id] ?? variant.inStock,
    }));
    return { ...product, variants, inStock: variants.some((variant) => variant.inStock) };
  }, [product, stock]);
}

/**
 * Compute the price of one unit, as the backend does.
 *
 * @param variant The variant.
 * @param quantity How many are bought.
 * @returns The price, or null when the variant has none.
 */
export function unitPrice(variant: Variant, quantity: number): ProductPrice | null {
  const { price, tiers } = variant;
  if (!price) return null;
  const tier = tiers.findLast(({ from }) => from <= quantity);
  return { ...price, amount: Math.min(price.amount, tier?.amount ?? price.amount) };
}

/** The price of what is chosen. */
export function SelectedPrice() {
  return <Price price={useSelection().unitPrice} showVat />;
}

/** One group of choices per option; hidden when there is nothing to choose. */
export function VariantPicker() {
  const { product, options, choose } = useSelection();
  const id = useId();
  if (product.variants.length < 2) return null;
  return (
    <div className="mk-variants">
      {product.options.map(({ title, values }) => (
        <fieldset key={title} className="mk-options">
          <legend>{title}</legend>
          {values.map((value) => (
            <label key={value} className="mk-option">
              <input
                type="radio"
                name={`${id}-${title}`}
                checked={options[title] === value}
                onChange={() => choose(title, value)}
              />
              <span>{value}</span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

/** "Buy more, save more": the price of each quantity, and what it saves. */
export function VolumeTiers() {
  const { variant, quantity, setQuantity } = useSelection();
  const { t, money } = useStore();
  const name = useId();
  if (!variant?.price || variant.tiers.length === 0) return null;
  const { amount, currency } = variant.price;
  const tiers = [{ from: 1, amount }, ...variant.tiers];
  return (
    <fieldset className="mk-tiers">
      <legend>{t("product.tiers")}</legend>
      {tiers.map((tier) => (
        <label key={tier.from} className="mk-tier">
          <input
            type="radio"
            name={name}
            checked={tiers.findLast(({ from }) => from <= quantity) === tier}
            onChange={() => setQuantity(tier.from)}
          />
          <span>
            {t("product.tier", { quantity: tier.from, price: money(tier.amount, currency) })}
          </span>
          {tier.amount < amount && (
            <strong className="mk-price-saving">
              {t("price.save", { percent: Math.round((1 - tier.amount / amount) * 100) })}
            </strong>
          )}
        </label>
      ))}
    </fieldset>
  );
}

/** Buttons and a field to choose a quantity. */
export function QuantityPicker(props: { value: number; onChange: (value: number) => void }) {
  const { value, onChange } = props;
  const { t } = useStore();
  return (
    <div className="mk-quantity" role="group" aria-label={t("field.quantity")}>
      <button
        type="button"
        aria-label="−"
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <output>{value}</output>
      <button
        type="button"
        aria-label="+"
        disabled={value >= 100}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}

/**
 * The buttons that the store chose: one puts what is chosen in the cart, the other one goes to the
 * checkout with this product only.
 *
 * @param props Another text for the first button, and whether there is room for only one.
 */
export function BuyButtons({ label, isCompact }: { label?: ReactNode; isCompact?: boolean }) {
  const { variant, quantity, choices, isBlocked } = useSelection();
  const { t, config, href } = useStore();
  const { add } = useCart();
  const router = useRouter();
  const task = useTask(async (buyNow: boolean) => {
    await add({ variantId: variant!.id, quantity, choices, buyNow });
    if (buyNow) router.push(href("/checkout"));
  });
  const { buttons } = config.cart;
  const problem = !variant ? t("product.choose") : !variant.inStock && t("product.soldOut");
  const isDisabled = Boolean(problem) || !variant?.price || isBlocked || task.isRunning;
  const first = buttons === "buy_now";
  const shown = buttons === "both" && !problem && !isCompact ? [first, !first] : [first];
  return (
    <div className="mk-add">
      {shown.map((buyNow, index) => (
        <button
          key={String(buyNow)}
          type="button"
          className={index === 0 ? "mk-button" : "mk-button-secondary"}
          disabled={isDisabled}
          onClick={() => void task.run(buyNow)}
        >
          {problem || (index === 0 && label) || t(buyNow ? "product.buyNow" : "product.addToCart")}
        </button>
      ))}
      <ErrorMessage>{task.error}</ErrorMessage>
    </div>
  );
}

/** Keeps the button at hand on a phone, once the first one is out of sight. */
export function StickyBuyBar({ children }: { children: ReactNode }) {
  const { product } = useSelection();
  const area = useRef<HTMLDivElement>(null);
  const [isShown, setShown] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setShown(!entry!.isIntersecting && entry!.boundingClientRect.top < 0),
    );
    observer.observe(area.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div ref={area}>{children}</div>
      <div className="mk-sticky" hidden={!isShown}>
        <span className="mk-sticky-title">{product.title}</span>
        <SelectedPrice />
        <BuyButtons isCompact />
      </div>
    </>
  );
}

/** When the product would arrive if it were ordered today, and what delivery costs. */
export function DeliveryEstimate() {
  const { variant, quantity } = useSelection();
  const { region, locale, t, money, date } = useStore();
  const country = countryIn(region.countries, countryOf(locale));
  const [methods, setMethods] = useState<DeliveryMethod[] | null>(null);
  useEffect(() => {
    if (!variant) return;
    let isCurrent = true;
    storeApi<{ methods: DeliveryMethod[] }>("delivery-estimate", {
      query: { locale, country, variant_id: variant.id, quantity },
    })
      .then((answer) => isCurrent && setMethods(answer.methods))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [variant, country, locale, quantity]);
  const [cheapest] = methods ?? [];
  return (
    // The space is kept, so that the page does not move when the answer arrives.
    <p className="mk-delivery" aria-live="polite">
      {cheapest ? (
        <>
          <span>
            {t("delivery.estimate", { from: date(cheapest.from), to: date(cheapest.to) })}
          </span>{" "}
          <span>
            {cheapest.price > 0
              ? t("delivery.price", { price: money(cheapest.price, cheapest.currency_code) })
              : t("delivery.free")}
          </span>
        </>
      ) : (
        methods && t("delivery.none")
      )}
    </p>
  );
}

/** Payment methods, returns and security, right above the button. */
export function TrustBar({ paymentMethods }: { paymentMethods: string[] }) {
  const { config, t } = useStore();
  return (
    <ul className="mk-trust" aria-label={t("trust.label")}>
      {paymentMethods.length > 0 && (
        <li>{t("trust.payment", { methods: paymentMethods.join(", ") })}</li>
      )}
      <li>{t("trust.returns", { days: config.returnDays })}</li>
      <li>{t("trust.secure")}</li>
    </ul>
  );
}
