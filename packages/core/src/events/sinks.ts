import type {
  ConsentPurpose,
  ContactResolver,
  DeliveryResult,
  EventName,
  EventSink,
  OutboundEvent,
} from "@moduler/contracts";
import type { Consents } from "../privacy/index.js";
import type { SignedPost } from "../webhooks/index.js";

/** A webhook of the store. */
export interface EndpointTarget {
  url: string;
  purpose: "OPERATIONS" | "MARKETING";
  secret_encrypted: string;
}

interface Dependencies {
  /** What the store has turned on, by name. */
  sinks: Readonly<Record<string, EventSink>>;
  consents: Pick<Consents, "allows">;
  contacts: ContactResolver;
  post: SignedPost;
}

/** Events that an endpoint cannot use without knowing whom they are about. */
const NEEDS_CONTACT: readonly EventName[] = ["contact.captured"];

/** Those who hear of the events. None receives one that its person did not consent to. */
export class Sinks {
  /** @param deps Who is turned on, the consents and the contacts. */
  constructor(private readonly deps: Dependencies) {}

  /** @param event The name of an event. @returns Who wants it. */
  namesFor(event: EventName): string[] {
    return Object.entries(this.deps.sinks).flatMap(([name, { events }]) =>
      !events || events.includes(event) ? [name] : [],
    );
  }

  /**
   * Send an event to one receiver.
   *
   * @param name The receiver.
   * @param endpoint The webhook, when it is one.
   * @param event The event.
   * @returns What became of it; null when the receiver is not turned on any more.
   */
  async send(
    name: string,
    endpoint: EndpointTarget | null,
    event: OutboundEvent,
  ): Promise<DeliveryResult | null> {
    const sink = endpoint
      ? this.#endpoint(endpoint)
      : Object.hasOwn(this.deps.sinks, name)
        ? this.deps.sinks[name]!
        : null;
    if (!sink) return null;
    if (sink.purpose && !(await this.deps.consents.allows(event, sink.purpose))) {
      return { status: "SKIPPED_NO_CONSENT" };
    }
    return sink.send(event);
  }

  /** @param endpoint A webhook of the store. @returns What sends it the events. */
  #endpoint(endpoint: EndpointTarget): EventSink {
    const purpose: ConsentPurpose | null = endpoint.purpose === "MARKETING" ? "MARKETING" : null;
    return {
      purpose,
      send: async (event) => {
        const contact =
          purpose && NEEDS_CONTACT.includes(event.name)
            ? await this.deps.contacts.resolve(event)
            : null;
        return this.deps.post(endpoint, {
          event_id: event.eventId,
          type: event.name,
          schema_version: event.schemaVersion,
          occurred_at: event.occurredAt.toISOString(),
          subject_id: event.subjectId,
          data: event.properties,
          ...(contact && {
            contact: { email: contact.email, first_name: contact.firstName ?? null },
          }),
        });
      },
    };
  }
}
