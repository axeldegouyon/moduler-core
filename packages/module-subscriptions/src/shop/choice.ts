import type { Choices } from "@moduler/sdk/shop";
import { useFeature } from "@moduler/storefront";

/** What the definition lets browsers know. */
interface Settings {
  discountPercent: number;
}

/** @returns The settings of the module; null while it is off. */
export const useSettings = (): Settings | null => useFeature<Settings>("subscriptions");

/** @param choices What a line of the cart keeps. @returns Its days between two deliveries, if any. */
export function intervalOf(choices: Choices): number | null {
  const own = choices.subscriptions as { interval_days?: number } | undefined;
  return own?.interval_days ?? null;
}
