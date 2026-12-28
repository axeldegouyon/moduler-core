import type { EventName } from "./events.js";

/** Every transactional email of Moduler. */
export const EMAIL_TEMPLATES = [
  "order_placed",
  "order_preparing",
  "order_shipped",
  "order_delivered",
  "order_cancelled",
  "order_refunded",
  "withdrawal_acknowledged",
  "privacy_confirm",
  "customer_sign_in",
  "affiliate_sign_in",
  "affiliate_payout_method_missing",
  "affiliate_payout_method_changed",
  "subscription_renewal_notice",
  "subscription_last_delivery",
  "subscription_payment_failed",
  "subscription_paused",
  "subscription_postponed",
  "subscription_cancelled",
  "subscription_unavailable",
  "contact_message",
  "operator_alert",
  "operator_password_reset",
  "operator_invite",
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

/** The marketing emails a store may start from; the operator reviews and starts each one. */
export const CAMPAIGN_NAMES = [
  "cart_abandoned",
  "browse_abandoned",
  "how_to_use",
  "review_request",
  "cross_sell",
  "customer_inactive",
] as const;
export type CampaignName = (typeof CAMPAIGN_NAMES)[number];

export type DefaultEmailName = EmailTemplate | CampaignName;

/** Who an email is for, or what it is about: the admin lists the emails by group. */
export type EmailGroup = "orders" | "subscriptions" | "accounts" | "affiliates" | "operators";

/** A list shown under the text of an email. */
export type EmailBlock = "items" | "trackings" | "withdrawn_items";

/** Something the text of an email can show, written `{name}`. */
export interface EmailValue {
  /** Shown in the previews. */
  sample: string | number;
  /** Written as a date, or as a date and a time, in the language of the reader. */
  format?: "date" | "datetime";
  /** It can be missing. The paragraph that holds it is then left out. */
  isOptional?: true;
  /** The text must show it: without it, the email is of no use or does not follow the law. */
  isEssential?: true;
}

/** What an email needs besides its words, which are in `@moduler/languages`. */
export interface EmailModel {
  group: EmailGroup;
  /** Property that holds the address of the button. Without it, the email has no button. */
  link?: string;
  /** The parts shown under the text. */
  blocks?: readonly EmailBlock[];
  /** Property that holds the address to answer to; the store by default. */
  replyTo?: string;
  /** What its text can show, besides `SHARED_VALUES`. */
  values: Readonly<Record<string, EmailValue>>;
}

/** What the text of every email can show. */
export const SHARED_VALUES = {
  store_name: { sample: "Sample store" },
  support_email: { sample: "help@example.com" },
} as const satisfies Record<string, EmailValue>;

const firstName: EmailValue = { sample: "Anna", isOptional: true };
const orderValues: EmailModel["values"] = {
  order_number: { sample: 1001, isEssential: true },
  first_name: firstName,
  total_text: { sample: "54.90 €" },
};
const deliveryValues: EmailModel["values"] = {
  ...orderValues,
  estimated_from: { sample: "2026-01-12", format: "date", isOptional: true },
  estimated_to: { sample: "2026-01-15", format: "date", isOptional: true },
};
const order = { group: "orders", link: "status_url", blocks: ["items"] } as const;
const subscription = { group: "subscriptions", link: "manage_url", blocks: ["items"] } as const;
const renewalDate: EmailValue = { sample: "2026-02-01", format: "date" };
const amount: EmailValue = { sample: "24.90 €" };
/** The customer must know when they are charged and how much before it happens. */
const chargeValues: EmailModel["values"] = {
  first_name: firstName,
  renewal_on: { ...renewalDate, isEssential: true },
  amount_text: { ...amount, isEssential: true },
};
const signIn = {
  link: "sign_in_url",
  values: { valid_minutes: { sample: 30 } },
} as const;

/** Every transactional email, by name. */
export const EMAIL_MODELS: Readonly<Record<EmailTemplate, EmailModel>> = {
  order_placed: {
    ...order,
    values: { ...deliveryValues, total_text: { sample: "54.90 €", isEssential: true } },
  },
  order_preparing: { ...order, values: deliveryValues },
  order_shipped: { ...order, blocks: ["trackings", "items"], values: deliveryValues },
  order_delivered: { ...order, values: orderValues },
  order_cancelled: { ...order, values: orderValues },
  order_refunded: {
    ...order,
    values: {
      ...orderValues,
      order_number: { sample: 1001 },
      refunded_text: { sample: "54.90 €", isEssential: true },
    },
  },
  withdrawal_acknowledged: {
    ...order,
    blocks: ["withdrawn_items"],
    // The law asks for what was withdrawn, and for the date and the time.
    values: {
      order_number: { sample: 1001, isEssential: true },
      withdrawn_at: { sample: "2026-01-05T10:00:00Z", format: "datetime", isEssential: true },
      withdrawn_by: { sample: "Anna Sample" },
      return_instructions: {
        sample: "Send the items to 1 Sample Street, 75001 Paris.",
        isOptional: true,
        isEssential: true,
      },
    },
  },
  privacy_confirm: { group: "accounts", link: "confirm_url", values: {} },
  customer_sign_in: { group: "accounts", ...signIn },
  affiliate_sign_in: { group: "affiliates", ...signIn },
  affiliate_payout_method_missing: {
    group: "affiliates",
    link: "portal_url",
    values: { first_name: firstName },
  },
  affiliate_payout_method_changed: {
    group: "affiliates",
    values: { first_name: firstName, provider: { sample: "PayPal", isEssential: true } },
  },
  subscription_renewal_notice: { ...subscription, values: chargeValues },
  subscription_last_delivery: { ...subscription, values: chargeValues },
  subscription_payment_failed: {
    ...subscription,
    values: { first_name: firstName, amount_text: amount },
  },
  subscription_paused: { ...subscription, values: { first_name: firstName } },
  subscription_postponed: {
    ...subscription,
    values: { first_name: firstName, renewal_on: renewalDate },
  },
  subscription_cancelled: { ...subscription, values: { first_name: firstName } },
  subscription_unavailable: { ...subscription, values: { first_name: firstName } },
  contact_message: {
    group: "operators",
    replyTo: "reply_to",
    values: {
      name: { sample: "Anna Sample" },
      reply_to: { sample: "anna@example.com" },
      message: { sample: "Hello,\nDo you deliver to Belgium?", isEssential: true },
    },
  },
  operator_alert: {
    group: "operators",
    values: {
      title: { sample: "An order waits for the supplier" },
      description: { sample: "Order 1001 was refused by the supplier.", isEssential: true },
    },
  },
  operator_password_reset: { group: "operators", link: "reset_url", values: {} },
  operator_invite: { group: "operators", link: "invite_url", values: {} },
};

/** What starts a campaign, and the address of its button. */
export interface CampaignModel {
  /** The event that sends it. */
  event: EventName;
  /** Property that holds the address of the button; the store itself by default. */
  link?: string;
}

/** Every campaign a store may start from, by name. */
export const CAMPAIGN_MODELS: Readonly<Record<CampaignName, CampaignModel>> = {
  cart_abandoned: { event: "cart.abandoned", link: "resume_url" },
  browse_abandoned: { event: "product.browse_abandoned" },
  how_to_use: { event: "order.delivered" },
  review_request: { event: "review.requested", link: "review_url" },
  cross_sell: { event: "order.cross_sell_due" },
  customer_inactive: { event: "customer.inactive" },
};

/** @param template An email. @returns Everything its text can show, by name. */
export function valuesOf(template: EmailTemplate): Readonly<Record<string, EmailValue>> {
  return { ...SHARED_VALUES, ...EMAIL_MODELS[template].values };
}
