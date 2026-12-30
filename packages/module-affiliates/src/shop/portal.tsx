"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ErrorMessage,
  Field,
  Form,
  Status,
  storeApi,
  StoreApiError,
  useErrorText,
  useOnce,
  useTask,
} from "@moduler/sdk/storefront";
import type { AffiliateAccount } from "../account.ts";
import { type OwnText, useStore } from "./store.ts";

/** Commissions, payments and payout method of the signed-in affiliate. */
export function AffiliatePortal() {
  const { t, href, money, date } = useStore();
  const toText = useErrorText();
  const [account, setAccount] = useState<AffiliateAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    try {
      setAccount(await storeApi<AffiliateAccount>("affiliates/me"));
    } catch (cause) {
      if (cause instanceof StoreApiError && cause.status === 401) {
        window.location.replace(href("/affiliates/sign-in"));
      } else setError(toText(cause));
    }
  };
  useOnce(() => void load());
  if (error) return <ErrorMessage>{error}</ErrorMessage>;
  if (!account) return <Status>{t("common.loading")}</Status>;
  const state = (status: string) => t(`affiliate.${status}` as OwnText);
  return (
    <div className="mk-portal">
      <h2>{account.name}</h2>
      <p>{t("affiliate.rate", { rate: Math.round(account.commission_rate * 10_000) / 100 })}</p>
      <dl>
        <dt>{t("affiliate.link")}</dt>
        <dd>{account.link}</dd>
        <dt>{t("affiliate.codes")}</dt>
        <dd>{account.codes.join(", ") || "–"}</dd>
      </dl>
      <section>
        <h3>{t("affiliate.totals")}</h3>
        {account.totals.length === 0 && <p>{t("affiliate.nothing")}</p>}
        <ul>
          {account.totals.map((total) => (
            <li key={`${total.currency_code}-${total.status}`}>
              {state(total.status)}: {money(total.amount, total.currency_code)}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>{t("affiliate.payouts")}</h3>
        {account.payouts.length === 0 && <p>{t("affiliate.nothing")}</p>}
        <ul>
          {account.payouts.map((payout) => (
            <li key={payout.date}>
              {date(payout.paid_at ?? payout.date, true)}:{" "}
              {money(payout.amount, payout.currency_code)}, {state(payout.status)}
            </li>
          ))}
        </ul>
      </section>
      <PayoutMethod method={account.payout_method} onChange={load} />
    </div>
  );
}

/** Choose one of the ways the store pays with. */
function PayoutMethod(props: {
  method: AffiliateAccount["payout_method"];
  onChange: () => Promise<void>;
}) {
  const { method, onChange } = props;
  const { t, locale, href } = useStore();
  const [mustSignIn, setMustSignIn] = useState(false);
  const task = useTask(async (body: object) => {
    try {
      const { url } = await storeApi<{ url: string | null }>("affiliates/me/payout-method", {
        method: "POST",
        query: { locale },
        body,
      });
      if (url) window.location.assign(url);
      else await onChange();
    } catch (error) {
      if (!(error instanceof StoreApiError) || error.status !== 403) throw error;
      setMustSignIn(true);
    }
  });
  if (method.available.length === 0) return null;
  return (
    <section>
      <h3>{t("affiliate.method")}</h3>
      <p>
        {method.ready && method.provider
          ? `${t("affiliate.methodReady", { provider: method.provider })} ${method.account ?? ""}`
          : t("affiliate.methodMissing")}
      </p>
      {mustSignIn && (
        <p role="alert">
          {t("affiliate.signInAgain")}{" "}
          <Link href={href("/affiliates/sign-in")}>{t("affiliate.signIn")}</Link>
        </p>
      )}
      {method.available.map(({ name, title, asks_email }) =>
        asks_email ? (
          <Form
            key={name}
            submit={t("affiliate.useMethod", { provider: title })}
            onSubmit={({ email }) => task.run({ provider: name, email })}
          >
            <Field
              name="email"
              type="email"
              label={t("affiliate.payoutEmail", { provider: title })}
            />
          </Form>
        ) : (
          <button
            key={name}
            type="button"
            className="mk-button-secondary"
            disabled={task.isRunning}
            onClick={() => void task.run({ provider: name })}
          >
            {t("affiliate.useMethod", { provider: title })}
          </button>
        ),
      )}
      <ErrorMessage>{task.error}</ErrorMessage>
    </section>
  );
}
