import type {
  ContactResolver,
  DeliveryResult,
  EventSink,
  MarketingGateway,
  OutboundEvent,
  StoreConfig,
} from "@moduler/contracts";
import type { Hooks } from "../kernel/index.js";
import type { Db } from "../platform/database.js";
import type { SignedLinks } from "../platform/links.js";

interface Dependencies {
  db: Db;
  /** The tool. It applies the marketing consent itself, for each contact. */
  tool: Pick<MarketingGateway, "track">;
  contacts: ContactResolver;
  links: Pick<SignedLinks, "address" | "link">;
  hooks: Pick<Hooks, "call">;
  config: Pick<StoreConfig, "defaultLocale" | "links">;
}

/** Sends the events to a marketing tool, only for the people whose email the store knows. */
export class MarketingSink implements EventSink {
  readonly purpose = null;

  /** @param deps The tool, and what its emails need. */
  constructor(private readonly deps: Dependencies) {}

  /** @inheritdoc */
  async send(event: OutboundEvent): Promise<DeliveryResult> {
    const { tool, contacts } = this.deps;
    const contact = await contacts.resolve(event);
    if (!contact) return { status: "SKIPPED_NO_EMAIL" };
    try {
      const links = await this.#linksOf(event, contact.locale);
      const properties = { ...event.properties, ...links };
      await tool.track(contact.email, { ...event, properties });
      return { status: "SENT" };
    } catch (error) {
      const { status } = error as { status?: unknown };
      return { status: "RETRY", ...(typeof status === "number" && { responseCode: status }) };
    }
  }

  /**
   * Add what an email needs, such as links. They open something without a password, so they are
   * made when the event leaves and are never kept.
   *
   * @param event The event.
   * @param locale The language of the contact, if it is known.
   * @returns What is added to the event.
   */
  async #linksOf(event: OutboundEvent, contactLocale?: string | null) {
    const { db, links, hooks, config } = this.deps;
    const locale = contactLocale ?? config.defaultLocale;
    const { name, properties } = event;
    const { cart_id } = properties as { cart_id?: string };
    if (name === "cart.abandoned" && cart_id) {
      const { cartDays } = config.links;
      return { resume_url: links.link(locale, "cart", "cart-resume", cart_id, cartDays) };
    }
    const added = await hooks.call("marketing.event", db, { name, properties, locale });
    return Object.assign({}, ...added.map(({ answer }) => answer)) as Record<string, unknown>;
  }
}
