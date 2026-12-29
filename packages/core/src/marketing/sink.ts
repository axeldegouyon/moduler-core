import type {
  ContactResolver,
  DeliveryResult,
  EventSink,
  MarketingGateway,
  OutboundEvent,
  StoreConfig,
} from "@moduler/config";
import type { SignedLinks } from "../platform/links.js";
import type { Reviews } from "../reviews/index.js";

interface Dependencies {
  /** The tool. It applies the marketing consent itself, for each contact. */
  marketing: Pick<MarketingGateway, "track">;
  contacts: ContactResolver;
  links: Pick<SignedLinks, "address" | "link">;
  reviews: Pick<Reviews, "invite">;
  config: Pick<StoreConfig, "defaultLocale" | "links">;
}

/** Sends the events to the marketing tool, only for the people whose email the store knows. */
export class MarketingSink implements EventSink {
  readonly purpose = null;

  /** @param deps The tool, and what its emails need. */
  constructor(private readonly deps: Dependencies) {}

  /** @inheritdoc */
  async send(event: OutboundEvent): Promise<DeliveryResult> {
    const { marketing, contacts } = this.deps;
    const contact = await contacts.resolve(event);
    if (!contact) return { status: "SKIPPED_NO_EMAIL" };
    try {
      const links = await this.#linksOf(event, contact.locale);
      const properties = { ...event.properties, ...links };
      await marketing.track(contact.email, { ...event, properties });
      return { status: "SENT" };
    } catch (error) {
      const { status } = error as { status?: unknown };
      return { status: "RETRY", ...(typeof status === "number" && { responseCode: status }) };
    }
  }

  /**
   * Build the links that an email needs. They open something without a password, so they are made
   * when the event leaves and are never kept.
   *
   * @param event The event.
   * @param locale The language of the contact, if it is known.
   * @returns What is added to the event.
   */
  async #linksOf(event: OutboundEvent, locale?: string | null): Promise<Record<string, string>> {
    const { links, reviews, config } = this.deps;
    const language = locale ?? config.defaultLocale;
    const { cart_id, order_id } = event.properties as { cart_id?: string; order_id?: string };
    if (event.name === "cart.abandoned" && cart_id) {
      const { cartDays } = config.links;
      return { resume_url: links.link(language, "cart", "cart-resume", cart_id, cartDays) };
    }
    if (event.name === "review.requested" && order_id) {
      const token = await reviews.invite(order_id, config.links.reviewDays);
      return token ? { review_url: `${links.address(language, "review")}#token=${token}` } : {};
    }
    return {};
  }
}
