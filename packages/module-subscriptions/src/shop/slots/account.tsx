"use client";

import { ErrorMessage, Status, storeApi, useErrorText } from "@moduler/storefront";
import type { ScreenSlots } from "@moduler/storefront/shop";
import { useCallback, useEffect, useState } from "react";
import type { ShownSubscription } from "../../shown.ts";
import { useStore } from "../store.ts";
import { SubscriptionCard } from "../subscriptions.tsx";

/** The subscriptions of the customer, on their account. */
export default function AccountSubscriptions({ account }: ScreenSlots["account"]) {
  const { t, locale } = useStore();
  const toText = useErrorText();
  const [subscriptions, setSubscriptions] = useState<ShownSubscription[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const answer = await storeApi<{ subscriptions: ShownSubscription[] }>("subscriptions", {
        query: { locale },
      });
      setSubscriptions(answer.subscriptions);
    } catch (cause) {
      setError(toText(cause));
    }
  }, [locale, toText]);
  useEffect(() => void load(), [load]);
  return (
    <section>
      <h2>{t("subscription.title")}</h2>
      <ErrorMessage>{error}</ErrorMessage>
      {!subscriptions && !error && <Status>{t("common.loading")}</Status>}
      {subscriptions?.length === 0 && <p>{t("subscription.none")}</p>}
      {subscriptions?.map((subscription) => (
        <SubscriptionCard
          key={subscription.id}
          subscription={subscription}
          account={account}
          onChange={load}
        />
      ))}
    </section>
  );
}
