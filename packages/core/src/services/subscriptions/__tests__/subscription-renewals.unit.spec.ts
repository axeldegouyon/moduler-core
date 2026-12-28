import { SubscriptionRenewals } from "../subscription-renewals";

const NOW = new Date("2026-01-01T08:00:00Z");
const RENEWAL_ON = "2026-01-04";

const renewal = (id: string) => ({
  id,
  subscription_id: id,
  amount: 20,
  currency_code: "eur",
  renewal_on: RENEWAL_ON,
  subscription: {
    id,
    status: "ACTIVE",
    next_renewal_on: RENEWAL_ON,
    variant_id: "variant_1",
    interval_days: 30,
    amount: 20,
    customer_id: "cus_1",
    payment_method_ref: "pm_1",
  },
});

const setup = (over: { due?: object[]; send?: (id: string) => void } = {}) => {
  const announced: string[] = [];
  const published: { name: string; properties: Record<string, unknown> }[] = [];
  const logger = { error: jest.fn() };
  const store = {
    openRenewals: async () => undefined,
    listSubscriptionRenewals: async () => ["a", "b", "c"].map(renewal),
    claimDueRenewals: jest.fn(async () => over.due ?? []),
    retrieveSubscriptionRenewal: async () => ({ status: "PENDING" }),
    markNotified: async (id: string) => void announced.push(id),
    markRenewalPaid: async () => false,
  };
  const deps = {
    config: {
      identity: { timeZone: "Europe/Paris" },
      subscriptions: { noticeDays: 3, postponeDays: 7 },
    },
    container: {
      resolve: () => ({
        execute: (_key: string, work: () => unknown) => work(),
        graph: async () => ({ data: [] }),
      }),
    },
    store,
    logger,
    subscriptions: {
      quote: async () => ({ unitPrice: 9, total: 18 }),
      intervalsOf: async () => [30],
    },
    notices: {
      send: async (_template: string, { id }: { id: string }) => over.send?.(id),
      subjectOf: async () => "subject_1",
    },
    cards: { list: async () => [{ id: "pm_1" }] },
    carts: { build: async () => ({ id: "cart_1" }) },
    payments: { pay: async () => ({ status: "PAID", orderId: "order_1" }) },
    orders: { read: async () => ({ total: 18 }) },
    events: { publish: async (event: (typeof published)[number]) => void published.push(event) },
    alerts: { raise: jest.fn() },
  };
  const renewals = new SubscriptionRenewals(deps as never);
  return { renewals, announced, published, logger, store };
};

describe("SubscriptionRenewals", () => {
  it("goes on with the others when one cannot be announced", async () => {
    const { renewals, announced, logger, store } = setup({
      send: (id) => {
        if (id === "b") throw new Error("mail down");
      },
    });
    await renewals.run(NOW);
    expect(announced).toEqual(["a", "c"]);
    expect(store.claimDueRenewals).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it("tells what was charged, which can be less than what was announced", async () => {
    const { renewals, published, logger } = setup({ due: [renewal("a")] });
    await renewals.run(NOW);
    expect(logger.error).not.toHaveBeenCalled();
    expect(published).toEqual([
      expect.objectContaining({
        name: "subscription.renewed",
        properties: expect.objectContaining({ order_id: "order_1", value: 18, currency: "eur" }),
      }),
    ]);
  });
});
