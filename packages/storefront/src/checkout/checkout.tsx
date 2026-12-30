"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, type ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { storeApi, StoreApiError } from "../client/api.js";
import {
  CheckField,
  ErrorMessage,
  Field,
  Form,
  SelectField,
  Status,
  useTask,
} from "../client/form.js";
import { cartEvent, useCart, useOnce, useStore } from "../client/store.js";
import { CartLines, CartTotals, CodeForm, FreeShippingBar } from "../components/cart.js";
import { consent } from "../consent/manager.js";
import type {
  Cart,
  CheckoutResult,
  OpenedPayment,
  PlacedOrder,
  ShippingOption,
} from "@moduler/contracts/shop";
import { countryName } from "../client/format.js";
import { countryIn, countryOf } from "@moduler/contracts/browser";
import {
  type BeforePayment,
  type PaymentSteps,
  PaymentStepsProvider,
  Slot,
} from "../slots/slots.js";
import { track, trackPurchase } from "../tracking/track.js";
import { renderersOf } from "./payment.js";

type Step = "details" | "shipping" | "payment";

/**
 * The checkout, on one page and without an account.
 *
 * @param props The path of the terms of sale.
 */
export function Checkout(props: { termsPath: string | null }) {
  const { t, config } = useStore();
  const { cart, isReady } = useCart();
  const [reached, setStep] = useState<Step>("details");
  // A cart that is empty after the order must not flash while the next page opens.
  const [isPlaced, setPlaced] = useState(false);
  if (!isReady) return <Status>{t("common.loading")}</Status>;
  if (isPlaced) return <Status>{t("checkout.finishing")}</Status>;
  if (!cart || cart.items.length === 0) return <p>{t("cart.empty")}</p>;
  if (config.isCheckoutDisabled) {
    return (
      <div className="mk-cart-page">
        <Status>{t("checkout.disabled")}</Status>
        <CartLines cart={cart} />
        <CartTotals cart={cart} />
      </div>
    );
  }
  // An order placed in another tab leaves a new cart, whose address nobody gave yet.
  const step = cart.address ? reached : "details";
  return (
    <div className="mk-checkout">
      <CheckoutStart cart={cart} />
      <div className="mk-checkout-steps">
        {config.paymentMethods.length > 0 && (
          <p className="mk-checkout-methods">
            {t("checkout.accepted", { methods: config.paymentMethods.join(", ") })}
          </p>
        )}
        <Section title={t("checkout.contact")}>
          {step === "details" ? (
            <DetailsForm cart={cart} onDone={() => setStep("shipping")} />
          ) : (
            <DetailsSummary cart={cart} onEdit={() => setStep("details")} />
          )}
        </Section>
        {step !== "details" && (
          <Section title={t("checkout.shipping")}>
            <ShippingForm key={cart.address?.country_code} onReady={() => setStep("payment")} />
          </Section>
        )}
        {step === "payment" && (
          <Section title={t("checkout.payment")}>
            <PaymentStep cart={cart} termsPath={props.termsPath} onPlaced={() => setPlaced(true)} />
          </Section>
        )}
      </div>
      <aside className="mk-checkout-summary" aria-label={t("cart.title")}>
        <FreeShippingBar cart={cart} />
        <CartLines cart={cart} />
        <CodeForm cart={cart} />
        <CartTotals cart={cart} />
      </aside>
    </div>
  );
}

/** Records the start of the checkout, once. */
function CheckoutStart({ cart }: { cart: Cart }) {
  useOnce(() => track("checkout.started", cartEvent(cart)));
  return null;
}

/** A titled part of the checkout. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mk-checkout-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** The fields of an address, which browsers can fill in. */
export function AddressFields(props: {
  address?: Partial<Record<string, string | null>> | null;
  countries: string[];
}) {
  const { address, countries } = props;
  const { t, locale } = useStore();
  const value = (name: string) => address?.[name] ?? "";
  return (
    <>
      <div className="mk-row">
        <Field
          name="first_name"
          label={t("field.firstName")}
          autoComplete="given-name"
          defaultValue={value("first_name")}
        />
        <Field
          name="last_name"
          label={t("field.lastName")}
          autoComplete="family-name"
          defaultValue={value("last_name")}
        />
      </div>
      <Field
        name="address_1"
        label={t("field.address")}
        autoComplete="address-line1"
        defaultValue={value("address_1")}
      />
      <Field
        name="address_2"
        label={t("field.address2")}
        autoComplete="address-line2"
        required={false}
        defaultValue={value("address_2")}
      />
      <div className="mk-row">
        <Field
          name="postal_code"
          label={t("field.postalCode")}
          autoComplete="postal-code"
          maxLength={12}
          defaultValue={value("postal_code")}
        />
        <Field
          name="city"
          label={t("field.city")}
          autoComplete="address-level2"
          defaultValue={value("city")}
        />
      </div>
      <SelectField
        name="country_code"
        label={t("field.country")}
        value={countryIn(countries, address?.country_code, countryOf(locale))}
        options={countries.map((code) => ({ value: code, label: countryName(code, locale) }))}
      />
      <Field
        name="phone"
        type="tel"
        label={t("field.phone")}
        autoComplete="tel"
        maxLength={30}
        defaultValue={value("phone")}
      />
    </>
  );
}

/** Who orders and where the parcel goes. */
function DetailsForm({ cart, onDone }: { cart: Cart; onDone: () => void }) {
  const { t, locale, policyVersion } = useStore();
  const { setCart } = useCart();
  return (
    <Form
      submit={t("common.continue")}
      onSubmit={async ({ email, newsletter, ...address }) => {
        const answer = await storeApi<{ cart: Cart }>("checkout/details", {
          method: "POST",
          query: { locale },
          body: { email, address },
        });
        if (newsletter) {
          // An offer by email is never worth losing an order for.
          void storeApi("contacts", {
            method: "POST",
            body: {
              email,
              locale,
              subject_id: consent.get()?.subjectId ?? crypto.randomUUID(),
              opt_in: true,
              source: "checkout",
              policy_version: policyVersion,
            },
          }).catch(() => undefined);
        }
        setCart(answer.cart);
        onDone();
      }}
    >
      <Field
        name="email"
        type="email"
        label={t("field.email")}
        autoComplete="email"
        defaultValue={cart.email ?? ""}
      />
      <CheckField name="newsletter" label={t("checkout.newsletter")} />
      <AddressFields address={cart.address} countries={cart.countries} />
    </Form>
  );
}

/** What was given in the first step. */
function DetailsSummary({ cart, onEdit }: { cart: Cart; onEdit: () => void }) {
  const { t, locale } = useStore();
  const { address } = cart;
  return (
    <div className="mk-checkout-done">
      <p>
        {cart.email}
        <br />
        {address?.first_name} {address?.last_name}, {address?.address_1}, {address?.postal_code}{" "}
        {address?.city}, {countryName(address?.country_code ?? "", locale)}
      </p>
      <button type="button" className="mk-link" onClick={onEdit}>
        {t("checkout.edit")}
      </button>
    </div>
  );
}

/** The ways to ship; the cheapest one is chosen first, because it costs the least. */
function ShippingForm({ onReady }: { onReady: () => void }) {
  const { t, money, date, locale } = useStore();
  const { cart, setCart } = useCart();
  const [options, setOptions] = useState<ShippingOption[] | null>(null);
  const choice = useTask(async (optionId: string) => {
    const answer = await storeApi<{ cart: Cart }>("checkout/shipping", {
      method: "POST",
      query: { locale },
      body: { option_id: optionId },
    });
    setCart(answer.cart);
    onReady();
  });
  const list = useTask(async () => {
    const answer = await storeApi<{ options: ShippingOption[] }>("checkout/shipping");
    const sorted = [...answer.options].sort((a, b) => a.price - b.price);
    setOptions(sorted);
    const current = sorted.find((option) => option.id === cart?.shipping_option_id) ?? sorted[0];
    // Chosen again even when unchanged: its price follows the address and the items.
    if (current) await choice.run(current.id);
  });
  useOnce(() => void list.run());
  if (!options) {
    return list.error ? (
      <ErrorMessage>{list.error}</ErrorMessage>
    ) : (
      <Status>{t("common.loading")}</Status>
    );
  }
  if (options.length === 0) return <ErrorMessage>{t("checkout.noShipping")}</ErrorMessage>;
  return (
    <fieldset className="mk-shipping" disabled={choice.isRunning}>
      <legend className="mk-visually-hidden">{t("checkout.shipping")}</legend>
      {options.map((option) => (
        <label key={option.id}>
          <input
            type="radio"
            name="shipping"
            checked={cart?.shipping_option_id === option.id}
            onChange={() => void choice.run(option.id)}
          />
          <span>
            {option.name}
            <small>
              {t("delivery.estimate", { from: date(option.from), to: date(option.to) })}
            </small>
          </span>
          <strong>
            {option.price > 0 ? money(option.price, option.currency_code) : t("delivery.free")}
          </strong>
        </label>
      ))}
      <ErrorMessage>{choice.error}</ErrorMessage>
    </fieldset>
  );
}

/** Every way to pay, and the agreements the order needs. A cart that costs nothing is only confirmed. */
function PaymentStep(props: { cart: Cart; termsPath: string | null; onPlaced: () => void }) {
  const { cart, termsPath, onPlaced } = props;
  const { region, loadModule, config, locale, t, money, href } = useStore();
  const { isSignedIn, refresh } = useCart();
  const place = usePlaceOrder();
  const [saveCard, setSaveCard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { steps, needsCard, prepare } = usePaymentSteps();
  const renderers = renderersOf(region.paymentProviders, config, loadModule, needsCard);
  const shown = cart.total > 0 ? renderers : [];

  /** Whether to keep the card, with a payment that can. */
  const savesCard = (provider: string) =>
    provider in config.cardKeepers && (needsCard || (isSignedIn && saveCard));

  const start = (provider: string) => async () => {
    setError(null);
    const problem = await prepare();
    if (problem) {
      setError(problem);
      return null;
    }
    let opened: OpenedPayment;
    try {
      opened = await storeApi<OpenedPayment>("checkout/payment", {
        method: "POST",
        body: { provider, saves_card: savesCard(provider), total: cart.total },
      });
    } catch (cause) {
      if (!(cause instanceof StoreApiError) || cause.status !== 409) throw cause;
      // Nobody pays another amount than the one they read.
      await refresh();
      setError(t("checkout.changed"));
      return null;
    }
    const { next } = opened;
    if (next?.kind === "page") {
      window.location.assign(next.url);
      return null;
    }
    return { data: next?.data ?? {} };
  };
  const finish = async () => {
    if (await place()) onPlaced();
    else setError(t("checkout.failed"));
  };
  return (
    <div className="mk-payments">
      <PaymentStepsProvider value={steps}>
        <Slot name="checkout.payment" cart={cart} />
      </PaymentStepsProvider>
      <p className="mk-legal">
        {termsPath && (
          <>
            {t("checkout.terms")} <Link href={href(termsPath)}>{t("checkout.termsLink")}</Link>
            .{" "}
          </>
        )}
        {t("checkout.withdrawal", { days: config.returnDays })}
      </p>
      <ErrorMessage>{error}</ErrorMessage>
      <Suspense fallback={<Status>{t("common.loading")}</Status>}>
        {cart.total === 0 && <FreeOrder onConfirm={finish} />}
        {shown.map(({ provider, Renderer }) => (
          <Fragment key={provider}>
            {provider in config.cardKeepers && (
              <CardKeeping
                title={config.cardKeepers[provider]!}
                isNeeded={needsCard}
                isChecked={saveCard}
                onChange={setSaveCard}
              />
            )}
            <Renderer
              settings={config.payments[provider]?.settings as never}
              amount={cart.total}
              currency={cart.currency}
              locale={locale}
              offersPayLater={cart.total >= (config.payLaterMinimum ?? 0)}
              savesCard={savesCard(provider)}
              payLabel={t("checkout.pay", { amount: money(cart.total, cart.currency) })}
              start={start(provider)}
              finish={finish}
              fail={(reason = t("checkout.failed")) => setError(reason)}
              returnUrl={`${window.location.origin}${href("/checkout/return")}`}
            />
          </Fragment>
        ))}
      </Suspense>
    </div>
  );
}

/** Orders what a code or an offer made free. */
function FreeOrder({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const { t } = useStore();
  const task = useTask(onConfirm);
  return (
    <div className="mk-payment">
      <ErrorMessage>{task.error}</ErrorMessage>
      <button
        type="button"
        className="mk-button"
        disabled={task.isRunning}
        onClick={() => void task.run()}
      >
        {t("checkout.free")}
      </button>
    </div>
  );
}

/** Says that the card is kept, or lets a customer who is signed in choose it. */
function CardKeeping(props: {
  /** Who keeps it. */
  title: string;
  isNeeded: boolean;
  isChecked: boolean;
  onChange: (isChecked: boolean) => void;
}) {
  const { t } = useStore();
  const { isSignedIn } = useCart();
  if (props.isNeeded) return <p>{t("checkout.saveNeeded", { provider: props.title })}</p>;
  if (!isSignedIn) return null;
  return (
    <CheckField
      name="save-card"
      label={t("checkout.saveCard")}
      checked={props.isChecked}
      onChange={props.onChange}
    />
  );
}

/** @returns What the modules do before a payment, whether one keeps the card, and what does it all. */
function usePaymentSteps() {
  const [known, setKnown] = useState<ReadonlyMap<string, BeforePayment>>(new Map());
  const steps = useMemo(
    (): PaymentSteps => ({
      set: (id, step) =>
        setKnown((former) => {
          const next = new Map(former);
          if (step) next.set(id, step);
          else next.delete(id);
          return next;
        }),
    }),
    [],
  );
  const all = [...known.values()];
  /** @returns The first reason not to pay yet, or null. */
  const prepare = async () => {
    for (const { run } of all) {
      const problem = await run();
      if (problem) return problem;
    }
    return null;
  };
  return { steps, prepare, needsCard: all.some((step) => step.needsCard) };
}

/** @returns A function that places the order and opens the next page; false when nothing is paid. */
function usePlaceOrder(): () => Promise<boolean> {
  const router = useRouter();
  const { href } = useStore();
  const { setCart } = useCart();
  return async () => {
    const result = await completeOrder();
    if (result.status === "UNPAID") return false;
    if (result.status === "PLACED") {
      if (result.first) trackPurchase(result.order);
      setCart(null);
    }
    router.replace(href("/order-confirmed"));
    return true;
  };
}

/**
 * Ask the server to turn the paid cart into an order. The payment provider's own message to
 * the store may be doing it at the same moment, so a conflict is tried again.
 *
 * @returns What became of the payment, and whether the order is shown for the first time.
 */
async function completeOrder(): Promise<CheckoutResult & { first: boolean }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await storeApi("checkout/complete", { method: "POST" });
    } catch (error) {
      const isBusy = error instanceof StoreApiError && [0, 409, 503].includes(error.status);
      if (!isBusy || attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
  }
}

/** The page a bank sends the visitor back to. */
export function CheckoutReturn() {
  const { t, href } = useStore();
  const place = usePlaceOrder();
  const [hasFailed, setFailed] = useState(false);
  const task = useTask(async () => setFailed(!(await place())));
  useOnce(() => void task.run());
  if (!hasFailed && !task.error) return <Status>{t("checkout.finishing")}</Status>;
  return (
    <div>
      <ErrorMessage>{t("checkout.failed")}</ErrorMessage>
      <Link href={href("/checkout")} className="mk-button">
        {t("checkout.title")}
      </Link>
    </div>
  );
}

/**
 * Thanks the customer and links to the order's status page. While the bank examines the payment,
 * it says so: the order exists once the bank accepts.
 *
 * @param props What to show below for the products bought, for example how to use them.
 */
export function OrderConfirmation(props: { children?: (order: PlacedOrder) => ReactNode }) {
  const { t } = useStore();
  const { isSignedIn } = useCart();
  const [last, setLast] = useState<{ order: PlacedOrder | null; is_pending: boolean }>();
  useEffect(() => {
    storeApi<{ order: PlacedOrder | null; is_pending: boolean }>("checkout/order")
      .then(setLast)
      .catch(() => setLast({ order: null, is_pending: false }));
  }, []);
  if (!last) return <Status>{t("common.loading")}</Status>;
  const { order } = last;
  if (!order) return <p>{t(last.is_pending ? "confirmation.pending" : "confirmation.none")}</p>;
  return (
    <div className="mk-confirmation">
      <h1>{t("confirmation.title")}</h1>
      <p>{t("confirmation.number", { number: order.order_number })}</p>
      <p>{t("confirmation.email")}</p>
      <a href={order.status_url} className="mk-button">
        {t("confirmation.status")}
      </a>
      {!isSignedIn && <p>{t("confirmation.account")}</p>}
      {props.children?.(order)}
    </div>
  );
}
