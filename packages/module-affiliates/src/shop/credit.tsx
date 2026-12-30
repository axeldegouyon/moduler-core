"use client";

import { storeApi, useCart, useConsent } from "@moduler/sdk/storefront";
import { useEffect } from "react";
import { forgetReferral, readReferral } from "./referral.ts";

/** Credits the cart to the affiliate whose link was followed. The backend checks the consent. */
export function Credit() {
  const { cart } = useCart();
  const choice = useConsent();
  const cartId = cart?.id;
  useEffect(() => {
    if (choice && !choice.marketing) forgetReferral();
    const handle = readReferral();
    if (!cartId || !handle || !choice?.marketing) return;
    // The visitor buys the same without it.
    void storeApi("affiliates/attribution", {
      method: "POST",
      keepalive: true,
      body: { cart_id: cartId, handle, subject_id: choice.subjectId },
    }).catch(() => undefined);
  }, [cartId, choice]);
  return null;
}
