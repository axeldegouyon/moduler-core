import type { EmailTemplate } from "./emails.js";
import type { ConsentPurpose, EventName } from "./events.js";
import type { StoreConfig } from "./settings.js";
import type { BaseConfig } from "./store-config.js";

type Env = Readonly<Record<string, string | undefined>>;

/** What an adapter is built from: the store, and the environment that holds its secrets. */
export interface AdapterContext {
  config: StoreConfig;
  env: Env;
}

/** What a payment provider is built from, before the database can be read. */
export interface PaymentContext {
  config: BaseConfig;
  env: Env;
}

/** Builds an adapter. It runs again after a change of the store's settings. */
export type AdapterFactory<T> = (context: AdapterContext) => T;

/** The person an event is about, when the store knows their email. */
export interface Contact {
  email: string;
  phone?: string | null;
  firstName?: string | null;
  locale?: string | null;
}

/** A commerce event, as it leaves the store. */
export interface OutboundEvent {
  eventId: string;
  name: EventName;
  schemaVersion: number;
  occurredAt: Date;
  subjectId: string;
  customerId: string | null;
  properties: Record<string, unknown>;
  /** For the sinks that need it by contract; never part of what other tools receive. */
  userAgent?: string | null;
}

/** What a sink did with an event. A `RETRY` is tried again for a day. */
export type DeliveryResult =
  | { status: "SENT"; responseCode?: number }
  | { status: "SKIPPED_NO_CONSENT" | "SKIPPED_NO_EMAIL" }
  | { status: "RETRY"; responseCode?: number };

/** Finds who an event is about. */
export interface ContactResolver {
  resolve(event: OutboundEvent): Promise<Contact | null>;
}

/**
 * Port to a tool that receives the store's events on the server, for example an analytics
 * service. The outbox calls it, with retries, and only with the consent it asks for.
 */
export interface EventSink {
  /** The consent the sink needs, or null when it needs none. */
  readonly purpose: ConsentPurpose | null;
  /** The events it receives; every event when it is left out. */
  readonly events?: readonly EventName[];
  /** @param event The event. @returns What was done; a temporary failure is a RETRY. */
  send(event: OutboundEvent): Promise<DeliveryResult>;
}

/** Builds a sink, which may ask who an event is about. */
export type EventSinkFactory = (
  context: AdapterContext & { contacts: ContactResolver },
) => EventSink;

/** What preparing a tool changed there. */
export interface SetupReport {
  /** What was missing; what the operator changed in the tool is never replaced. */
  created: string[];
  /** What an operator has to review and start in the tool. */
  toStart: string[];
}

/** An adapter that can prepare its tool, for example create its templates. */
export interface Preparable {
  /** Create what is missing in the tool. It can run again after every upgrade. */
  setup?(): Promise<SetupReport>;
}

/** Port to the store's marketing tool, which sends the campaigns. */
export interface MarketingGateway extends Preparable {
  /** Create or update a profile. `optIn` is given only when the person has just chosen. */
  identify(profile: { email: string; locale: string; optIn?: boolean }): Promise<void>;
  setSubscription(email: string, subscribed: boolean): Promise<void>;
  /** Record an event on a profile, which can start a journey; its id lets the tool drop a repeat. */
  track(email: string, event: OutboundEvent): Promise<void>;
  /** @returns Among the given emails, those who received campaigns since a date and opened none. */
  listUnengaged(emails: string[], since: Date): Promise<string[]>;
  /** @returns Among the given emails, those that opted out in the tool. */
  listOptOuts(emails: string[]): Promise<string[]>;
  /** Delete everything the tool knows about a person. */
  erase(email: string): Promise<void>;
}

/** An email ready to leave: Moduler wrote it, with the words and the design of the store. */
export interface TransactionalMessage {
  /** The same for a repeated message, so that the service can drop it. */
  messageId: string;
  /** Which email it is, for the services that count them. */
  template: EmailTemplate;
  from: { name: string; address: string };
  to: string;
  replyTo: string;
  locale: string;
  subject: string;
  html: string;
  text: string;
  /** Files such as an invoice. */
  attachments?: readonly EmailAttachment[];
}

export interface EmailAttachment {
  filename: string;
  /** The type of the file, such as `application/pdf`. */
  contentType: string;
  /** The file, in base64. */
  content: string;
}

/** Port to the service that sends the emails customers wait for. */
export interface TransactionalMailer {
  /** @param message The email. @throws If it was not accepted; the caller may try again. */
  send(message: TransactionalMessage): Promise<void>;
}

/** A payment provider, as Medusa declares it. Its id is its name in the store config. */
export interface PaymentProviderModule {
  /** The package or the file that exports the provider. */
  resolve: string;
  options?: Record<string, unknown>;
}

/** The pages that a CDN has to forget. Every path starts with a slash and the language. */
export interface OutdatedPages {
  /** Pages, whatever the parameters in their address when the CDN allows it. */
  paths: readonly string[];
  /** Beginnings of addresses: everything under them is out of date. */
  prefixes: readonly string[];
}

/** Port to a CDN, which keeps the pages of the store near the visitors. */
export interface ContentDeliveryNetwork {
  /**
   * Forget pages. It must leave alone the other sites of the same account.
   *
   * @param pages The pages, or all those of the store. Forgetting more than asked is allowed.
   * @throws {CdnError} If the CDN refused, or did not answer.
   */
  purge(pages: OutdatedPages | "all"): Promise<void>;
}

/** A CDN did not forget the pages. */
export class CdnError extends Error {
  /**
   * @param message What happened, without any secret: it is logged.
   * @param isTemporary Whether the same request may work a little later.
   */
  constructor(
    message: string,
    readonly isTemporary: boolean,
  ) {
    super(message);
    this.name = "CdnError";
  }
}

/** What the adapter of a CDN is built from. */
export interface CdnContext {
  config: BaseConfig;
  env: Env;
}

/** The CDNs a storefront installs, by name. `STORE_CDN_ADAPTER_KEY` chooses one. */
export type CdnAdapters = Readonly<Record<string, (context: CdnContext) => ContentDeliveryNetwork>>;

/** The adapters a store installs on its server, by family and by name. */
export interface IntegrationAdapters {
  /** Chosen by `STORE_EMAIL_ADAPTER_KEY`. */
  email?: Readonly<Record<string, AdapterFactory<TransactionalMailer>>>;
  /** Chosen by `STORE_MARKETING_ADAPTER_KEY`. */
  marketing?: Readonly<Record<string, AdapterFactory<MarketingGateway>>>;
  /** Those of `STORE_ANALYTICS_ADAPTER_KEYS` that receive events on the server. */
  analytics?: Readonly<Record<string, EventSinkFactory>>;
  /** Named by the payment providers of the regions. */
  payments?: Readonly<Record<string, (context: PaymentContext) => PaymentProviderModule>>;
}
