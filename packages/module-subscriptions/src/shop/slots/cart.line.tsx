"use client";

import type { ScreenSlots } from "@moduler/storefront/shop";
import { intervalOf } from "../choice.ts";
import { useStore } from "../store.ts";

/** How often a line of the cart is delivered. */
export default function Interval({ item }: ScreenSlots["cart.line"]) {
  const { t } = useStore();
  const days = intervalOf(item.choices);
  return days && <p>{t("subscription.each", { days })}</p>;
}
