import { expect, it } from "vitest";
import { stripeCards } from "./cards.ts";

it("describes a card, and nothing that could pay", () => {
  const card = { brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030 };
  expect(stripeCards.describe({ id: "pm_1", card: { ...card, fingerprint: "x" } })).toEqual(card);
  expect(stripeCards.describe({ id: "pm_2", sepa_debit: {} })).toBeNull();
});

it("says when nobody can confirm the payment", () => {
  expect(stripeCards.charge("pm_1", true)).toMatchObject({
    payment_method: "pm_1",
    off_session: true,
  });
  expect(stripeCards.charge("pm_1", false)).not.toHaveProperty("off_session");
});

it("reads the card, whether it is kept, and why it was refused", () => {
  expect(stripeCards.read({ payment_method: { id: "pm_1" }, client_secret: "cs" })).toEqual({
    cardId: "pm_1",
    isSaved: false,
    refusal: null,
    clientSecret: "cs",
  });
  const refused = {
    setup_future_usage: "off_session",
    last_payment_error: { code: "card_declined", decline_code: "insufficient_funds" },
  };
  expect(stripeCards.read(refused)).toEqual({
    cardId: null,
    isSaved: true,
    refusal: "insufficient_funds",
    clientSecret: null,
  });
});
