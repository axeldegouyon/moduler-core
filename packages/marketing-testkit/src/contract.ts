import assert from "node:assert/strict";
import type { MarketingGateway, OutboundEvent } from "@modulerjs/config";
import { type ContractCase, contractOf } from "@modulerjs/config/contract";

export type { ContractCase } from "@modulerjs/config/contract";

/** What the tests of a marketing tool provide so that the contract can exercise it. */
export interface MarketingHarness {
  gateway: MarketingGateway;
  /** @returns The ids of the events the tool received, in order. */
  receivedEvents(): string[];
  /** Make the tool refuse every request from now on. */
  refuse(): void;
}

const ANNA = "anna@example.com";
const BASILE = "basile@example.com";
const event: OutboundEvent = {
  eventId: "7f3c1a52-6f0b-4f43-9f57-1a2b3c4d5e6f",
  name: "order.placed",
  schemaVersion: 1,
  occurredAt: new Date("2026-01-05T10:00:00Z"),
  subjectId: "subject-1",
  customerId: null,
  properties: { order_id: "order_1" },
};

/**
 * List the checks every `MarketingGateway` must pass, for any test runner:
 *
 *     for (const { name, run } of marketingContract(createHarness)) it(name, run);
 *
 * @param createHarness Builds a fresh adapter and what stands for its tool.
 * @returns The cases, each failing with an assertion error.
 */
export function marketingContract(
  createHarness: () => MarketingHarness | Promise<MarketingHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  return [
    contract("remembers who agreed and who refused", async ({ gateway }) => {
      await gateway.identify({ email: ANNA, locale: "en", optIn: true });
      await gateway.identify({ email: BASILE, locale: "fr", optIn: false });
      assert.deepEqual(await gateway.listOptOuts([ANNA, BASILE]), [BASILE]);
    }),

    contract("follows a person who changes their mind", async ({ gateway }) => {
      await gateway.identify({ email: ANNA, locale: "en", optIn: true });
      await gateway.setSubscription(ANNA, false);
      assert.deepEqual(await gateway.listOptOuts([ANNA]), [ANNA]);
      await gateway.setSubscription(ANNA, true);
      assert.deepEqual(await gateway.listOptOuts([ANNA]), []);
    }),

    contract("keeps the choice of a person when only their profile changes", async (harness) => {
      const { gateway } = harness;
      await gateway.identify({ email: ANNA, locale: "en", optIn: false });
      await gateway.identify({ email: ANNA, locale: "fr" });
      assert.deepEqual(await gateway.listOptOuts([ANNA]), [ANNA]);
    }),

    contract("does not take a stranger for someone who refused", async ({ gateway }) => {
      assert.deepEqual(await gateway.listOptOuts([ANNA]), []);
      assert.deepEqual(await gateway.listOptOuts([]), []);
    }),

    contract("does not blame people who received no campaign", async ({ gateway }) => {
      await gateway.identify({ email: ANNA, locale: "en", optIn: true });
      assert.deepEqual(await gateway.listUnengaged([ANNA], new Date(0)), []);
    }),

    contract("records an event with its id, so that a repeat counts once", async (harness) => {
      await harness.gateway.track(ANNA, event);
      assert.deepEqual(harness.receivedEvents(), [event.eventId]);
    }),

    contract("forgets a person", async ({ gateway }) => {
      await gateway.identify({ email: ANNA, locale: "en", optIn: false });
      await gateway.erase(ANNA);
      assert.deepEqual(await gateway.listOptOuts([ANNA]), []);
    }),

    contract("creates nothing twice when it is prepared again", async ({ gateway }) => {
      await gateway.setup?.();
      assert.deepEqual((await gateway.setup?.())?.created ?? [], []);
    }),

    contract("fails when the tool refuses, so that Moduler tries again", async (harness) => {
      const { gateway } = harness;
      harness.refuse();
      await assert.rejects(gateway.track(ANNA, event));
      await assert.rejects(gateway.setSubscription(ANNA, false));
      await assert.rejects(gateway.erase(ANNA));
      await assert.rejects(gateway.listOptOuts([ANNA]), "a refusal must not read as no opt-out");
    }),
  ];
}
