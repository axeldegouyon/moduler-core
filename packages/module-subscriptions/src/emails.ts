import type { EmailModel, EmailValue } from "@moduler/sdk/email";
import type { EMAILS } from "./i18n/index.ts";

/** An email about a subscription. */
export type SubscriptionEmail = keyof (typeof EMAILS)["en"];

const model = { group: "subscriptions", link: "manage_url", blocks: ["items"] } as const;
const first_name: EmailValue = { sample: "Anna", isOptional: true };
const renewal_on: EmailValue = { sample: "2026-02-01", format: "date" };
const amount_text: EmailValue = { sample: "24.90 €" };
/** The customer must know when they are charged and how much before it happens. */
const charge: EmailModel["values"] = {
  first_name,
  renewal_on: { ...renewal_on, isEssential: true },
  amount_text: { ...amount_text, isEssential: true },
};

/** The emails about the subscriptions, by name. */
export const MODELS: Readonly<Record<SubscriptionEmail, EmailModel>> = {
  subscription_renewal_notice: { ...model, values: charge },
  subscription_last_delivery: { ...model, values: charge },
  subscription_payment_failed: { ...model, values: { first_name, amount_text } },
  subscription_paused: { ...model, values: { first_name } },
  subscription_postponed: { ...model, values: { first_name, renewal_on } },
  subscription_cancelled: { ...model, values: { first_name } },
  subscription_unavailable: { ...model, values: { first_name } },
};
