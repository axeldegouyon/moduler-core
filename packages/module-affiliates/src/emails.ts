import type { EmailModel } from "@moduler/sdk/email";
import type { EMAILS } from "./i18n/index.ts";

const group = "affiliates";
const values = { first_name: { sample: "Anna", isOptional: true } } as const;

/** The emails to the affiliates, by name. */
export const MODELS: Readonly<Record<keyof (typeof EMAILS)["en"], EmailModel>> = {
  affiliate_sign_in: { group, link: "sign_in_url", values: { valid_minutes: { sample: 30 } } },
  affiliate_payout_method_missing: { group, link: "portal_url", values },
  affiliate_payout_method_changed: {
    group,
    values: { ...values, provider: { sample: "PayPal", isEssential: true } },
  },
};
