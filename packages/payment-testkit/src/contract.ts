import assert from "node:assert/strict";
import {
  type AffiliatePayoutGateway,
  type DisputeReport,
  type KnownPayment,
  type PaymentAdapter,
  type PaymentReport,
  type PaymentRequest,
  PayoutRefusedError,
} from "@moduler/config";
import { type ContractCase, contractOf } from "@moduler/config/contract";

export type { ContractCase } from "@moduler/config/contract";

/** A message of a provider, as the store receives it. */
export interface ProviderMessage {
  rawBody: string;
  headers: Readonly<Record<string, unknown>>;
}

/** What the tests of a payment provide so that the contract can exercise it. */
export interface PaymentHarness {
  adapter: PaymentAdapter;
  /** Pay as the customer does. Left out when paying needs nothing from them. */
  approve?(payment: PaymentReport): void | Promise<void>;
  /** @returns The money that the store has, after the captures and the refunds. */
  balance(): number;
  /** Build the message that says that a payment changed. Left out for a provider that sends none. */
  sign?(payment: PaymentReport): ProviderMessage;
  /** Make the provider refuse every request from now on. */
  refuse(): void;
}

const AMOUNT = 54.9;
const REQUEST: PaymentRequest = {
  ...{ id: "pay_contract", amount: AMOUNT, currencyCode: "eur", description: "Sample store" },
  ...{
    locale: "fr",
    email: "shopper@example.com",
    customerRef: null,
    savesCard: false,
    card: null,
  },
  returnUrl: "https://example.com/fr/checkout/return",
};
/** Whether the store can count on the money. */
const isSure = ({ status }: PaymentReport) => status === "HELD" || status === "PAID";
const cents = (amount: number) => Math.round(amount * 100);

/**
 * List the checks that the payments of every module must pass, for any runner:
 *
 *     for (const { name, run } of paymentContract(createHarness)) it(name, run);
 *
 * @param createHarness Builds a fresh adapter and what stands for its service.
 * @returns The cases, each failing with an assertion error.
 */
export function paymentContract(
  createHarness: () => PaymentHarness | Promise<PaymentHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  /** Open a payment that its customer pays. */
  const pay = async ({ adapter, approve }: PaymentHarness): Promise<PaymentReport> => {
    const opened = await adapter.open(REQUEST);
    await approve?.(opened);
    const paid = await adapter.read(opened.ref);
    assert.ok(isSure(paid), `a payment that the customer made is ${paid.status}`);
    return paid;
  };
  /** Take the money, whether the provider waits for the store or not. */
  const take = async (harness: PaymentHarness): Promise<PaymentReport> => {
    const paid = await pay(harness);
    return paid.status === "HELD" ? harness.adapter.capture(paid, "contract:capture") : paid;
  };

  return [
    contract("opens the same payment when it is asked again", async ({ adapter }) => {
      const first = await adapter.open(REQUEST);
      const second = await adapter.open(REQUEST);
      assert.ok(first.ref, "the payment has no id");
      assert.equal(second.ref, first.ref);
      assert.equal(cents(first.amount), cents(AMOUNT));
      assert.equal(first.currencyCode, "eur");
    }),

    contract("takes no money before the customer pays", async (harness) => {
      const opened = await harness.adapter.open(REQUEST);
      if (harness.approve) {
        assert.equal(opened.status, "WAITING");
        assert.ok(opened.next, "nothing tells the customer what to do");
        const { status } = await harness.adapter.read(opened.ref);
        assert.equal(status, "WAITING", "paid without the customer");
      }
      assert.equal(harness.balance(), 0);
    }),

    contract("takes the money once, even when it is asked again", async (harness) => {
      const paid = await pay(harness);
      const taken = await take(harness);
      assert.equal(taken.status, "PAID");
      // The store asks again with what it knew when the first answer was lost.
      const again = await harness.adapter.capture(paid, "contract:capture");
      assert.equal(again.status, "PAID");
      assert.equal(cents(harness.balance()), cents(AMOUNT));
      assert.equal((await harness.adapter.read(paid.ref)).status, "PAID");
    }),

    contract("gives a part of the money back, once", async (harness) => {
      const taken: KnownPayment = await take(harness);
      await harness.adapter.refund(taken, 10, "contract:refund");
      await harness.adapter.refund(taken, 10, "contract:refund");
      assert.equal(cents(harness.balance()), cents(AMOUNT - 10));
    }),

    contract("closes a payment that was not taken, and accepts to do it again", async (harness) => {
      const opened = await harness.adapter.open(REQUEST);
      const closed = await harness.adapter.cancel(opened, "contract:cancel");
      assert.equal(closed.status, "CANCELLED");
      const again = await harness.adapter.cancel(opened, "contract:cancel");
      assert.equal(again.status, "CANCELLED");
      assert.equal(harness.balance(), 0);
    }),

    contract("says that a payment that was taken cannot be closed", async (harness) => {
      const taken = await take(harness);
      const { status } = await harness.adapter.cancel(taken, "contract:cancel");
      assert.equal(status, "PAID", "the store would think that nothing has to be given back");
    }),

    contract("believes only the messages its provider signed", async (harness) => {
      const { adapter, sign } = harness;
      assert.equal(await adapter.readWebhook("{}", {}), null, "a forged message was believed");
      if (!sign) return;
      const paid = await pay(harness);
      const { rawBody, headers } = sign(paid);
      const message = await adapter.readWebhook(rawBody, headers);
      assert.ok(message?.id, "the message of the provider was refused, or has no id");
      assert.ok(message.kind === "payment" && message.ref === paid.ref, "about nothing");
      assert.equal(
        await adapter.readWebhook(`${rawBody} `, headers),
        null,
        "accepted when altered",
      );
    }),

    contract("fails when the provider refuses, instead of pretending", async (harness) => {
      const paid = await pay(harness);
      harness.refuse();
      await assert.rejects(harness.adapter.capture(paid, "contract:late"));
      await assert.rejects(harness.adapter.refund(paid, 1, "contract:late-refund"));
      await assert.rejects(harness.adapter.open({ ...REQUEST, id: "pay_other" }));
    }),
  ];
}

/** What the tests of the disputes of a module provide so that the contract can exercise them. */
export interface DisputeHarness {
  adapter: Pick<PaymentAdapter, "readWebhook">;
  /** @returns The message that says that a payment is contested, signed by the provider. */
  sign(): ProviderMessage;
  /** What this message says. */
  expected: Pick<DisputeReport, "amount" | "currencyCode" | "paymentRef">;
}

/**
 * List the checks that the disputes of every payment module must pass.
 *
 * @param createHarness Builds the reader of a module and a message for it.
 * @returns The cases, each failing with an assertion error.
 */
export function disputeContract(
  createHarness: () => DisputeHarness | Promise<DisputeHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  return [
    contract("reads which payment is contested, and for how much", async (harness) => {
      const { rawBody, headers } = harness.sign();
      const message = await harness.adapter.readWebhook(rawBody, headers);
      assert.ok(message, "the message of the provider was refused");
      assert.ok(message.kind === "dispute", `the message was read as ${message.kind}`);
      const { amount, currencyCode, paymentRef, ...dispute } = message.dispute;
      assert.deepEqual({ paymentRef, amount, currencyCode }, harness.expected);
      assert.equal(dispute.status, "OPEN");
      assert.ok(message.id && dispute.ref, "the message or the dispute has no id");
      for (const date of [dispute.openedAt, dispute.reportedAt, dispute.dueBy ?? new Date()]) {
        assert.ok(!Number.isNaN(date.getTime()), "a date cannot be read");
      }
      const again = await harness.adapter.readWebhook(rawBody, headers);
      assert.equal(again?.id, message.id, "a repeated message has another id");
    }),

    contract("believes only the messages its provider signed", async ({ adapter, sign }) => {
      const { rawBody, headers } = sign();
      assert.equal(await adapter.readWebhook(rawBody, {}), null, "a forged message was believed");
      assert.equal(
        await adapter.readWebhook(`${rawBody} `, headers),
        null,
        "accepted when altered",
      );
    }),
  ];
}

/** What the tests of the saved cards of a module provide so that the contract can exercise them. */
export interface CardHarness {
  adapter: PaymentAdapter;
  /** Pay with a card that is kept, as the customer does. Left out when paying needs nothing. */
  approve?(payment: PaymentReport): void | Promise<void>;
  /** @returns The money that the store has. */
  balance(): number;
  /** What the bank answers to the next charge: a refusal, or a question to the customer. */
  answer(kind: "decline" | "confirm"): void;
}

/**
 * List the checks that the saved cards of every payment module must pass.
 *
 * @param createHarness Builds a fresh adapter and what stands for its service.
 * @returns The cases, each failing with an assertion error.
 */
export function cardContract(
  createHarness: () => CardHarness | Promise<CardHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  const customer = { id: "cus_1", email: "shopper@example.com", name: "Sample Customer" };
  /** Keep a card, by paying with it. */
  const keep = async ({ adapter, approve }: CardHarness) => {
    const customerRef = await adapter.cards!.remember(customer);
    const opened = await adapter.open({ ...REQUEST, customerRef, savesCard: true });
    await approve?.(opened);
    const paid = await adapter.read(opened.ref);
    assert.ok(paid.cardId, "the payment does not say which card it kept");
    return { customerRef, cardId: paid.cardId };
  };
  const charge = (customerRef: string, id: string): PaymentRequest => ({
    ...{ ...REQUEST, id: "pay_later", customerRef, card: { id, isCustomerAway: true } },
  });
  return [
    contract("keeps the card of a payment, and forgets it when it is asked", async (harness) => {
      const { customerRef, cardId } = await keep(harness);
      const cards = harness.adapter.cards!;
      const [card] = await cards.list(customerRef);
      assert.equal(card?.id, cardId);
      assert.match(card.last4, /^\d{4}$/);
      await cards.remove(customerRef, cardId);
      assert.deepEqual(await cards.list(customerRef), []);
    }),

    contract("holds the money of a kept card, without taking it", async (harness) => {
      const { customerRef, cardId } = await keep(harness);
      const before = harness.balance();
      const held = await harness.adapter.open(charge(customerRef, cardId));
      assert.equal(held.status, "HELD");
      assert.equal(harness.balance(), before, "taken before the store has an order");
      const taken = await harness.adapter.capture(held, "contract:capture-later");
      assert.equal(taken.status, "PAID");
      assert.equal(cents(harness.balance() - before), cents(AMOUNT));
    }),

    contract("says that the bank refuses a kept card", async (harness) => {
      const { customerRef, cardId } = await keep(harness);
      harness.answer("decline");
      const refused = await harness.adapter.open(charge(customerRef, cardId));
      assert.ok(!isSure(refused), "a refused card paid");
      assert.ok(refused.refusal, "the refusal has no code");
    }),

    contract("asks the customer when their bank wants it", async (harness) => {
      const { customerRef, cardId } = await keep(harness);
      harness.answer("confirm");
      const request = charge(customerRef, cardId);
      const asked = await harness.adapter.open({
        ...request,
        card: { id: cardId, isCustomerAway: false },
      });
      assert.equal(asked.status, "WAITING");
      assert.equal(asked.refusal, null);
      assert.equal(asked.next?.kind, "form");
    }),
  ];
}

/** What the tests of the payouts of a provider provide so that the contract can exercise them. */
export interface PayoutHarness {
  payouts: AffiliatePayoutGateway;
  /** An account that can be paid, as `onboard` returns it. */
  account: string;
  /** @returns The money that left the store. */
  sent(): number;
  /** @returns A message of the provider about a payout, signed. */
  sign(providerRef: string): ProviderMessage;
  /** Make the provider refuse every payout for good from now on. */
  refuse(): void;
}

/**
 * List the checks that the payouts of every payment module must pass.
 *
 * @param createHarness Builds a fresh gateway and what stands for its service.
 * @returns The cases, each failing with an assertion error.
 */
export function payoutContract(
  createHarness: () => PayoutHarness | Promise<PayoutHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  const payout = (account: string) => ({
    payoutId: "payout_1",
    idempotencyKey: "contract-payout",
    amount: AMOUNT,
    currencyCode: "eur",
    account,
  });
  return [
    contract("keeps the account that the store already knows", async ({ payouts, account }) => {
      const affiliate = { id: "aff_1", email: "partner@example.com", account };
      const known = await payouts.onboard(affiliate, "https://example.com/en/affiliates");
      assert.deepEqual(known, { account, ready: true, url: null });
    }),

    contract("pays once, even when it is asked again", async ({ payouts, account, sent }) => {
      const first = await payouts.send(payout(account));
      const second = await payouts.send(payout(account));
      assert.ok(first.providerRef, "the payout has no reference");
      assert.equal(second.providerRef, first.providerRef);
      assert.equal(sent(), AMOUNT);
      const { state } = await payouts.getStatus(first.providerRef);
      assert.ok(["PENDING", "PAID"].includes(state), `a payout that was sent is ${state}`);
    }),

    contract("says when a payout is refused for good", async (harness) => {
      harness.refuse();
      await assert.rejects(harness.payouts.send(payout(harness.account)), PayoutRefusedError);
    }),

    contract("believes only the messages its provider signed", async ({ payouts, sign }) => {
      const { rawBody, headers } = sign("ref_1");
      const webhook = await payouts.verifyWebhook(rawBody, headers);
      assert.ok(webhook, "the message of the provider was refused");
      assert.ok(webhook.externalEventId, "the message has no id");
      assert.equal(webhook.kind === "payout" && webhook.providerRef, "ref_1");
      assert.equal(await payouts.verifyWebhook(rawBody, {}), null, "a forged one was believed");
      const altered = await payouts.verifyWebhook(`${rawBody} `, headers);
      assert.equal(altered, null, "accepted when altered");
    }),
  ];
}
