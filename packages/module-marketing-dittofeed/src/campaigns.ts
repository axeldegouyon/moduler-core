import type { EmailCopy } from "@moduler/sdk/email";
import { CAMPAIGNS } from "./i18n/index.ts";

/** What starts a campaign, and the address of its button. */
interface CampaignModel {
  /** The event that sends it. */
  event: string;
  /** Property that holds the address of the button; the store itself by default. */
  link?: string;
}

/** A marketing email that a store may start from; the operator reviews and starts each one. */
export type CampaignName = keyof (typeof CAMPAIGNS)["en"];

/** Every campaign a store may start from, by name. */
export const CAMPAIGN_MODELS: Readonly<Record<CampaignName, CampaignModel>> = {
  cart_abandoned: { event: "cart.abandoned", link: "resume_url" },
  browse_abandoned: { event: "product.browse_abandoned" },
  how_to_use: { event: "order.delivered" },
  review_request: { event: "review.requested", link: "review_url" },
  cross_sell: { event: "order.cross_sell_due" },
  customer_inactive: { event: "customer.inactive" },
};

/** The names of the campaigns. */
export const CAMPAIGN_NAMES = Object.keys(CAMPAIGN_MODELS) as CampaignName[];

/** @param name A campaign. @param copies Its words. @returns The email of each step. */
export const stepsOf = (copies: Readonly<Record<CampaignName, unknown>>, name: CampaignName) =>
  copies[name] as EmailCopy | readonly EmailCopy[];
