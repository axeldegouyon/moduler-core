import { applySnapshot, canMoveTo } from "../fulfilment-stage";
import { addWorkingDays, estimateDelivery } from "../delivery-estimator";
import { HANDOFF_STATUSES, HandoffTransitionError, transitionHandoff } from "../handoff-status";
import { createShippingPricePolicy } from "../shipping-price-policy";

const shipping = (price: object, freeOver = {}) =>
  createShippingPricePolicy({
    price,
    freeOver,
    packagingAllowanceG: 0,
    rateChangeAlertPercent: 10,
  } as never);

describe("hand-off status", () => {
  const allowed = [
    "PENDING>SUBMITTED",
    "PENDING>IN_MANUAL_QUEUE",
    "PENDING>CANCELLED",
    "IN_MANUAL_QUEUE>SUBMITTED",
    "IN_MANUAL_QUEUE>CANCELLED",
    "SUBMITTED>CANCELLED",
    "BY_HAND>CANCELLED",
  ];

  it("allows only the documented transitions", () => {
    for (const from of HANDOFF_STATUSES) {
      for (const to of HANDOFF_STATUSES) {
        if (allowed.includes(`${from}>${to}`)) {
          expect(transitionHandoff(from, to)).toBe(to);
        } else {
          expect(() => transitionHandoff(from, to)).toThrow(HandoffTransitionError);
        }
      }
    }
  });
});

describe("fulfilment stage", () => {
  it("moves forward, skipping stages when the supplier does", () => {
    expect(canMoveTo(null, "RECEIVED")).toBe(true);
    expect(canMoveTo("RECEIVED", "SHIPPED")).toBe(true);
  });

  it("never moves backwards, repeats a stage or leaves CANCELLED", () => {
    expect(canMoveTo("SHIPPED", "PREPARING")).toBe(false);
    expect(canMoveTo("SHIPPED", "SHIPPED")).toBe(false);
    expect(canMoveTo("CANCELLED", "SHIPPED")).toBe(false);
  });

  it("cancels only before dispatch", () => {
    expect(canMoveTo("PREPARING", "CANCELLED")).toBe(true);
    expect(canMoveTo("SHIPPED", "CANCELLED")).toBe(false);
    expect(canMoveTo("DELIVERED", "CANCELLED")).toBe(false);
  });

  const preparing = { stage: "PREPARING" as const, supplierStage: null };

  it("keeps the last stage during a hold and reports its start once", () => {
    const started = applySnapshot({ ...preparing, onHold: false }, { onHold: true });
    expect(started).toEqual({ stage: null, onHold: true, holdStarted: true });
    const repeated = applySnapshot({ ...preparing, onHold: true }, { onHold: true });
    expect(repeated.holdStarted).toBe(false);
  });

  it("does not repeat over an operator what the supplier had already told", () => {
    const back = { stage: "RECEIVED" as const, onHold: false, supplierStage: "SHIPPED" as const };
    expect(applySnapshot(back, { stage: "SHIPPED", onHold: false }).stage).toBeNull();
    expect(applySnapshot(back, { stage: "DELIVERED", onHold: false }).stage).toBe("DELIVERED");
  });
});

describe("delivery estimate", () => {
  it("skips weekends", () => {
    const friday = "2026-01-02";
    expect(addWorkingDays(friday, 1)).toBe("2026-01-05");
  });

  it("adds handling and transit days", () => {
    expect(
      estimateDelivery("2026-01-05", {
        handlingDays: { min: 1, max: 2 },
        transitDays: { min: 2, max: 4 },
      }),
    ).toEqual({ from: "2026-01-08", to: "2026-01-13" });
  });
});

describe("shipping price", () => {
  const cost = { amount: 4.99, currencyCode: "eur" };

  it("passes the cost through, marks it up or charges a flat price", () => {
    expect(shipping({ type: "pass_through" }).price(cost, 10).amount).toBe(4.99);
    expect(shipping({ type: "markup", percent: 10, fixed: 1 }).price(cost, 10).amount).toBe(6.49);
    expect(shipping({ type: "flat", amount: 3 }).price(cost, 10).amount).toBe(3);
  });

  it("asks for what the currency can pay", () => {
    const yen = { amount: 731, currencyCode: "jpy" };
    const markup = { type: "markup", percent: 10, fixed: 0 };
    expect(shipping(markup).price(yen, 10)).toEqual({ amount: 804, currencyCode: "jpy" });
  });

  it("is free from the threshold of the cart's currency", () => {
    const policy = shipping({ type: "flat", amount: 3 }, { eur: 50 });
    expect(policy.price(cost, 49.99).amount).toBe(3);
    expect(policy.price(cost, 50).amount).toBe(0);
    expect(policy.price({ amount: 4, currencyCode: "sek" }, 500).amount).toBe(3);
  });
});
