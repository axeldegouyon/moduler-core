import assert from "node:assert/strict";
import { type Contact, type EventSink, EVENT_NAMES, type OutboundEvent } from "@modulerjs/config";
import type { ConsentChoice, Tracker, TrackingEvent } from "@modulerjs/config/browser";
import { type ContractCase, contractOf } from "@modulerjs/config/contract";

export type { ContractCase } from "@modulerjs/config/contract";

/** Who the event of the contract is about: give it to a sink that asks. */
export const sampleContact: Contact = {
  email: "shopper@example.com",
  phone: "+33612345678",
  firstName: "Sample",
  locale: "fr",
};

/** What the tests of a sink provide so that the contract can exercise it. */
export interface SinkHarness {
  sink: EventSink;
  /** @returns What the tool received, as text, in order. */
  received(): string[];
  /** Make the tool refuse every event from now on. */
  refuse(): void;
}

/** What the tests of a tool's browser side provide. */
export interface TrackerHarness {
  trackers: readonly Tracker[];
  /** Let the script of the tool finish loading, if it has one. */
  load?(): void | Promise<void>;
  /** @returns How many things the tool was told: visits, events, or scripts it loaded. */
  recorded(): number;
}

const item = { product_id: "prod_1", variant_id: "variant_1", quantity: 2 };
const worth = { value: 50, currency: "eur" };
const placed: OutboundEvent = {
  eventId: "7f3c1a52-6f0b-4f43-9f57-1a2b3c4d5e6f",
  name: "order.placed",
  schemaVersion: 1,
  occurredAt: new Date("2026-01-05T10:00:00Z"),
  subjectId: "subject-1",
  customerId: null,
  properties: { ...worth, order_id: "order_1", items: [item] },
};
const inBrowser = [
  { name: "product.viewed", properties: { ...worth, product_id: "prod_1" } },
  { name: "cart.updated", properties: { ...worth, cart_id: "cart_1", items: [item] } },
  { name: "checkout.started", properties: { ...worth, cart_id: "cart_1", items: [item] } },
  { name: "order.placed", properties: { ...worth, items: [item] } },
].map((event, index) => ({ ...event, eventId: `event-${index}` })) as unknown as TrackingEvent[];
const agreed: ConsentChoice = {
  subjectId: "subject-1",
  analytics: true,
  marketing: true,
  policyVersion: "1",
  at: 1_767_607_200_000,
};

/**
 * List the checks every `EventSink` must pass, for any test runner. The outbox asks for the
 * consent before it calls a sink, so the contract does not.
 *
 * @param createHarness Builds a fresh sink and what stands for its tool.
 * @returns The cases, each failing with an assertion error.
 */
export function sinkContract(
  createHarness: () => SinkHarness | Promise<SinkHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  return [
    contract("says which consent it needs, and which events it wants", ({ sink }) => {
      assert.ok([null, "ANALYTICS", "MARKETING"].includes(sink.purpose), "unknown consent");
      for (const name of sink.events ?? []) {
        assert.ok(EVENT_NAMES.includes(name), `no event is named ${name}`);
      }
    }),

    contract("sends an event with its id, so that the tool counts it once", async (harness) => {
      assert.equal((await harness.sink.send(placed)).status, "SENT");
      const sent = harness.received();
      assert.equal(sent.length, 1);
      assert.ok(sent[0]!.includes(placed.eventId), "the id of the event is missing");
    }),

    contract("never gives the email or the phone of a person as they are", async (harness) => {
      await harness.sink.send(placed);
      const sent = harness.received().join("\n").toLowerCase();
      assert.ok(!sent.includes(sampleContact.email), "the email is readable");
      assert.ok(!sent.includes(sampleContact.phone!.slice(1)), "the phone number is readable");
    }),

    contract("asks to try again when the tool refuses", async (harness) => {
      harness.refuse();
      assert.equal((await harness.sink.send(placed)).status, "RETRY");
    }),
  ];
}

/**
 * List the checks the browser side of every tool must pass, in a runner that has a `window`.
 *
 * @param createHarness Builds fresh trackers and what stands for their script.
 * @returns The cases, each failing with an assertion error.
 */
export function trackerContract(
  createHarness: () => TrackerHarness | Promise<TrackerHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  const start = ({ trackers }: TrackerHarness) => {
    for (const tracker of trackers) tracker.start?.(agreed);
  };
  const track = ({ trackers }: TrackerHarness) => {
    for (const event of inBrowser) for (const tracker of trackers) tracker.track?.(event);
  };
  return [
    contract("says which choices let it start", ({ trackers }) => {
      assert.ok(trackers.length > 0, "there is no tracker");
      for (const { purposes } of trackers) {
        for (const purpose of purposes) assert.ok(["analytics", "marketing"].includes(purpose));
      }
    }),

    contract("does nothing before the visitor's choice lets it start", (harness) => {
      assert.equal(harness.recorded(), 0);
    }),

    contract("records what the visitor does once it has started", async (harness) => {
      start(harness);
      await harness.load?.();
      const before = harness.recorded();
      track(harness);
      assert.ok(harness.recorded() > before, "nothing was recorded");
    }),

    contract("does not break the page when its script never loads", (harness) => {
      start(harness);
      track(harness);
    }),
  ];
}
