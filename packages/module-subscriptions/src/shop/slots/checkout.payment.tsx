"use client";

import type { ScreenSlots } from "@moduler/storefront/shop";
import { Agreement } from "../agreement.tsx";
import { intervalOf } from "../choice.ts";

/** What a customer agrees to before they pay for a subscription. */
export default function Mandate({ cart }: ScreenSlots["checkout.payment"]) {
  return cart.items.some((item) => intervalOf(item.choices)) && <Agreement cart={cart} />;
}
