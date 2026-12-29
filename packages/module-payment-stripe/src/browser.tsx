"use client";

import type { ConfirmPayment, PaymentRendererProps } from "@moduler/config/browser";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Stripe } from "@stripe/stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { type FormEvent, useMemo, useState } from "react";
import type { StripeBrowserSettings } from "./index.ts";
import { toMinorUnits } from "./units.ts";

/** Methods that let the customer pay later, as Stripe names them. */
const PAY_LATER = ["affirm", "afterpay_clearpay", "alma", "billie", "klarna", "scalapay", "zip"];
const clients = new Map<string, Promise<Stripe | null>>();

/** @param key The store's publishable key. @returns Stripe's client, whose script loads once. */
function clientOf(key: string): Promise<Stripe | null> {
  const client = clients.get(key) ?? loadStripe(key);
  clients.set(key, client);
  return client;
}

/** Shows the confirmation of the bank in a window over the page. */
export const confirmPayment: ConfirmPayment<StripeBrowserSettings> = async (
  { publishableKey },
  data,
) => {
  const stripe = await clientOf(publishableKey);
  const { error } = await stripe!.handleNextAction({
    clientSecret: data.client_secret as string,
  });
  return !error;
};

/** Cards, Apple Pay, Google Pay, Link and what the store enabled at Stripe. */
export default function StripePayment(props: PaymentRendererProps<StripeBrowserSettings>) {
  const { publishableKey, configuration } = props.settings;
  const stripe = useMemo(() => clientOf(publishableKey), [publishableKey]);
  return (
    <Elements
      stripe={stripe}
      options={{
        mode: "payment",
        amount: toMinorUnits(props.amount, props.currency),
        currency: props.currency,
        locale: props.locale.slice(0, 2) as "auto",
        setupFutureUsage: props.savesCard ? "off_session" : null,
        ...(configuration && { paymentMethodConfiguration: configuration }),
        ...(!props.offersPayLater && { excludedPaymentMethodTypes: PAY_LATER }),
      }}
    >
      <PaymentForm {...props} />
    </Elements>
  );
}

/** Stripe's fields and the button that states the obligation to pay. */
function PaymentForm(props: PaymentRendererProps<StripeBrowserSettings>) {
  const { start, finish, fail, returnUrl, payLabel } = props;
  const stripe = useStripe();
  const elements = useElements();
  const [isRunning, setRunning] = useState(false);
  const pay = async () => {
    fail(null);
    const checked = await elements!.submit();
    if (checked.error) return;
    const session = await start();
    if (!session) return;
    const { error } = await stripe!.confirmPayment({
      elements: elements!,
      clientSecret: session.data.client_secret as string,
      confirmParams: { return_url: returnUrl },
      redirect: "if_required",
    });
    // Stripe words its refusals in the visitor's language.
    if (error) fail(error.message);
    else await finish();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setRunning(true);
    void pay()
      .catch(() => fail())
      .finally(() => setRunning(false));
  };
  return (
    <form onSubmit={submit} className="mk-payment" aria-busy={isRunning}>
      <PaymentElement options={{ layout: "accordion" }} />
      <button type="submit" className="mk-button" disabled={!stripe || !elements || isRunning}>
        {payLabel}
      </button>
    </form>
  );
}
