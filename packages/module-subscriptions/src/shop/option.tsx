"use client";

import { type Product, unitPrice, useCart, useSelection } from "@moduler/sdk/storefront";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { subscriptionPrice } from "../price.ts";
import { useSettings } from "./choice.ts";
import { useStore } from "./store.ts";

/** One purchase or a subscription; the subscription is never chosen in advance. */
export function SubscriptionOption({ product }: { product: Product }) {
  const { variant, quantity, setChoice } = useSelection();
  const { t, money, href } = useStore();
  const { isSignedIn } = useCart();
  const settings = useSettings();
  const name = useId();
  const [interval, setInterval] = useState<number | null>(null);
  const { intervals = [] } = (product.extras.subscriptions ?? {}) as { intervals?: number[] };
  const discountPercent = settings?.discountPercent ?? 0;
  useEffect(() => {
    setChoice(
      "subscriptions",
      interval === null
        ? null
        : {
            value: { interval_days: interval },
            // Whoever subscribes needs an account, to change or to stop the deliveries.
            isBlocked: !isSignedIn,
            priceOf: (price) => ({
              ...price,
              amount: subscriptionPrice(price.amount, price.currency, discountPercent),
            }),
          },
    );
  }, [setChoice, interval, isSignedIn, discountPercent]);

  const [shortest] = intervals;
  if (!settings || !shortest || !variant) return null;
  const price = unitPrice(variant, quantity);
  const amount = price && subscriptionPrice(price.amount, price.currency, discountPercent);
  return (
    <fieldset className="mk-purchase">
      <label>
        <input
          type="radio"
          name={name}
          checked={interval === null}
          onChange={() => setInterval(null)}
        />
        <span>{t("subscribe.once")}</span>
      </label>
      <label>
        <input
          type="radio"
          name={name}
          checked={interval !== null}
          onChange={() => setInterval(shortest)}
        />
        <span>
          {discountPercent > 0
            ? t("subscribe.save", { percent: discountPercent })
            : t("subscribe.title")}
        </span>
      </label>
      {interval !== null && price && amount !== null && (
        <div className="mk-purchase-details">
          <select
            aria-label={t("subscription.every")}
            value={interval}
            onChange={(event) => setInterval(Number(event.target.value))}
          >
            {intervals.map((days) => (
              <option key={days} value={days}>
                {t("subscribe.every", { days })}
              </option>
            ))}
          </select>
          <p>
            {t("subscribe.info", {
              price: money(amount * quantity, price.currency),
              days: interval,
            })}
          </p>
          {!isSignedIn && <Link href={href("/account/sign-in")}>{t("subscribe.signIn")}</Link>}
        </div>
      )}
    </fieldset>
  );
}
