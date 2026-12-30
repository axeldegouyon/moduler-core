"use client";

import type { Cart } from "@moduler/sdk/shop";
import { CheckField, storeApi, useBeforePayment } from "@moduler/storefront";
import { useState } from "react";
import { intervalOf } from "./choice.ts";
import { useStore } from "./store.ts";

const DAY_MS = 86_400_000;

/** The agreement to the automatic payments, which the law asks for before the first one. */
export function Agreement({ cart }: { cart: Cart }) {
  const { t, money, date, config } = useStore();
  const [hasAgreed, setAgreed] = useState(false);
  // One sentence per subscription.
  const sentences = cart.items.flatMap((item) => {
    const days = intervalOf(item.choices);
    if (!days) return [];
    const next = new Date(Date.now() + days * DAY_MS).toISOString();
    return t("subscribe.agreement", {
      store: config.storeName,
      amount: money(item.unit_price * item.quantity + cart.shipping_total, cart.currency),
      date: date(next.slice(0, 10), true),
      days,
    });
  });
  useBeforePayment({
    // Nobody is there to type in a card when a delivery is charged.
    needsCard: true,
    run: async () => {
      if (!hasAgreed) return t("subscribe.agreementNeeded");
      await storeApi("subscriptions/agreement", {
        method: "POST",
        body: { cart_id: cart.id, mandate_text: sentences.join("\n") },
      });
      return null;
    },
  });
  return (
    <CheckField
      name="agreement"
      label={sentences.map((sentence) => (
        <span key={sentence}>{sentence} </span>
      ))}
      checked={hasAgreed}
      onChange={setAgreed}
    />
  );
}
