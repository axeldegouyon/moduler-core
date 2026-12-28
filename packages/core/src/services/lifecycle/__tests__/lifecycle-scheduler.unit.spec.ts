import { LifecycleScheduler } from "../lifecycle-scheduler";

describe("suppressUnengaged", () => {
  it("knows a customer whose address the tool gives back in another case", async () => {
    const customer = { id: "cus_1", email: "Anna@example.com", metadata: {} };
    const listCustomers = jest.fn().mockResolvedValueOnce([customer]).mockResolvedValue([]);
    const setOptIn = jest.fn();
    const publish = jest.fn();
    const scheduler = new LifecycleScheduler({
      container: { resolve: () => ({ listCustomers }) },
      marketing: { listUnengaged: async () => ["anna@example.com", "nobody@example.com"] },
      profiles: { setOptIn },
      events: { publish },
      config: { lifecycle: { suppressAfterDays: 180 } },
    } as never);
    await scheduler.suppressUnengaged();
    expect(setOptIn.mock.calls).toEqual([["Anna@example.com", false]]);
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ name: "contact.suppressed", customerId: "cus_1" }),
    );
  });
});

const NOW = new Date("2026-06-01T12:00:00Z");
const before = (hours: number) => new Date(+NOW - hours * 3_600_000);

describe("abandonedCarts", () => {
  it("reads once what was already sent, and sends only what is due", async () => {
    const cart = (id: string, hours: number, more: object = {}) => ({
      ...{ id, email: "anna@example.com", currency_code: "eur", customer_id: null, total: 20 },
      ...{ metadata: null, updated_at: before(hours) },
      items: [{ product_id: "p", variant_id: "v", quantity: 1, unit_price: 20 }],
      ...more,
    });
    const carts = [
      cart("first", 2),
      cart("second", 30),
      cart("lost", 24 * 15),
      cart("empty", 2, { items: [] }),
      cart("oneClick", 2, { metadata: { moduler_kind: "one-click" } }),
    ];
    const sent = new Set<string>();
    const published: { name: string; properties: Record<string, unknown> }[] = [];
    const listEventOutboxes = jest.fn(async ({ event_id }: { event_id: string[] }) =>
      event_id.filter((id) => sent.has(id)).map((id) => ({ event_id: id })),
    );
    const scheduler = new LifecycleScheduler({
      container: { resolve: () => ({ graph: async () => ({ data: carts }) }) },
      store: { listEventOutboxes },
      events: {
        publish: async (event: { eventId: string; name: string; properties: never }) => {
          sent.add(event.eventId);
          published.push(event);
        },
      },
      config: {
        lifecycle: { abandonedCartHours: [1, 24, 72], lostCartDays: 14, couponTemplates: {} },
      },
    } as never);
    await scheduler.abandonedCarts(NOW);
    const seen = published.map(({ name, properties }) => [
      name,
      properties.cart_id,
      properties.step,
    ]);
    expect(seen).toEqual([
      ["cart.abandoned", "first", 1],
      ["cart.abandoned", "second", 2],
      ["cart.lost", "lost", undefined],
    ]);
    expect(listEventOutboxes).toHaveBeenCalledTimes(1);
    await scheduler.abandonedCarts(NOW);
    expect(published).toHaveLength(3);
  });
});

describe("inactiveCustomers", () => {
  it("leaves out who bought again since, by email or by account", async () => {
    const order = (id: string, email: string, customerId: string | null) => ({
      ...{ id, email, customerId, subjectId: id, createdAt: before(24 * 90) },
    });
    const later = { createdAt: before(24) };
    const publish = jest.fn();
    const list = jest
      .fn()
      .mockResolvedValueOnce([
        order("gone", "gone@example.com", "cus_1"),
        order("sameEmail", "back@example.com", null),
        order("sameAccount", "old@example.com", "cus_3"),
      ])
      .mockResolvedValue([]);
    const listBuyers = jest.fn(async () => [
      { email: "back@example.com", customerId: null, ...later },
      { email: "new@example.com", customerId: "cus_3", ...later },
      { email: "gone@example.com", customerId: "cus_1", createdAt: before(24 * 200) },
    ]);
    const scheduler = new LifecycleScheduler({
      orders: { list, listBuyers },
      store: { listEventOutboxes: async () => [] },
      events: { publish },
      config: {
        lifecycle: { inactivityDays: 90, inactivityOfferDays: 30, couponTemplates: {} },
      },
    } as never);
    await scheduler.inactiveCustomers(NOW);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ name: "customer.inactive", subjectId: "gone" }),
    );
    expect(listBuyers).toHaveBeenCalledTimes(1);
  });
});
