"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ErrorMessage,
  type MessageKey,
  Status,
  storeApi,
  useCart,
  useFeature,
  useOnce,
  useTask,
} from "@moduler/sdk/storefront";
import { parseHandle, rememberReferral } from "./referral.ts";
import { useStore } from "./store.ts";

interface Referrer {
  name: string;
  code: string | null;
}

/**
 * Find who sent the visitor, and credit them if the visitor accepts it.
 *
 * @param handle The handle of the address, if any.
 * @returns The affiliate, or null when there is none.
 */
function useReferrer(handle: string | undefined): Referrer | null {
  const settings = useFeature<{ attributionWindowDays: number }>("affiliates");
  const [affiliate, setAffiliate] = useState<Referrer | null>(null);
  const days = settings?.attributionWindowDays;
  useEffect(() => {
    const known = parseHandle(handle);
    if (!known || !days) return;
    storeApi<{ affiliate: Referrer | null }>(`affiliates/welcome/${known}`)
      .then((answer) => setAffiliate(answer.affiliate))
      .catch(() => undefined);
    return rememberReferral(known, days);
  }, [handle, days]);
  return affiliate;
}

/** The code of an affiliate, applied in one tap. */
function ReferrerCode({ code }: { code: string }) {
  const { t } = useStore();
  const { applyCode } = useCart();
  const [isApplied, setApplied] = useState(false);
  const task = useTask(async () => {
    const reason = await applyCode(code);
    if (reason) task.setError(t(`code.${reason}` as MessageKey));
    else setApplied(true);
  });
  if (isApplied) return <Status>{t("affiliate.applied", { code })}</Status>;
  return (
    <>
      <p>
        {t("affiliate.code", { code })}{" "}
        <button
          type="button"
          className="mk-button-secondary"
          disabled={task.isRunning}
          onClick={() => void task.run()}
        >
          {t("affiliate.apply")}
        </button>
      </p>
      <ErrorMessage>{task.error}</ErrorMessage>
    </>
  );
}

/** Welcomes, on any page, a visitor whose address ends with `?ref=` and an affiliate's handle. */
export function ReferralNotice() {
  const { t } = useStore();
  const [handle, setHandle] = useState<string>();
  // Read in the browser, so that the pages stay the same for everyone.
  useOnce(() => setHandle(new URLSearchParams(window.location.search).get("ref") ?? undefined));
  const affiliate = useReferrer(handle);
  if (!affiliate) return null;
  return (
    <aside className="mk-referral">
      <p>{t("affiliate.welcome", { name: affiliate.name })}</p>
      {affiliate.code && <ReferrerCode code={affiliate.code} />}
    </aside>
  );
}

/** The page of an affiliate link: who recommends the store, and their code. */
export function AffiliateLanding({ handle }: { handle: string }) {
  const { t, href, config } = useStore();
  const affiliate = useReferrer(handle);
  return (
    <section className="mk-affiliate">
      <h1>{affiliate ? t("affiliate.welcome", { name: affiliate.name }) : config.storeName}</h1>
      {affiliate?.code && <ReferrerCode code={affiliate.code} />}
      <Link href={href("/")} className="mk-button">
        {t("affiliate.shop")}
      </Link>
    </section>
  );
}
