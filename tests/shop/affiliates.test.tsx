import affiliatesModule from "@moduler/module-affiliates";
import shop from "@moduler/module-affiliates/shop";
import { consent, ConsentBanner } from "@moduler/storefront";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { AffiliatePortal } from "../../packages/module-affiliates/src/shop/portal.js";
import { parseHandle } from "../../packages/module-affiliates/src/shop/referral.js";
import Credit from "../../packages/module-affiliates/src/shop/slots/background.js";
import Welcome from "../../packages/module-affiliates/src/shop/slots/layout.top.js";
import { AffiliateLanding } from "../../packages/module-affiliates/src/shop/welcome.js";
import { cart } from "../contracts/index.js";
import { openShop } from "./open.js";

const parts = [{ name: "background", folder: "affiliates", Component: Credit }];
const { show } = openShop({ definition: affiliatesModule, shop, parts });
const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const ANSWERS = {
  "GET cart": { cart, signed_in: false },
  "GET affiliates/welcome/anna": { affiliate: { name: "Anna", code: "ANNA" } },
  "POST cart/code": { cart, reason: null },
};
const hasCookie = () => document.cookie.includes("moduler_ref=anna");

it("accepts handles only", () => {
  expect(parseHandle("Anna-1")).toBe("anna-1");
  expect(parseHandle("a/b")).toBeNull();
  expect(parseHandle(undefined)).toBeNull();
});

describe("an affiliate link", () => {
  // A click changes the choice of the whole browser: each test starts from no choice.
  beforeEach(() => void (document.cookie = "moduler_consent=; Path=/; Max-Age=0"));
  const landing = (
    <>
      <AffiliateLanding handle="Anna" />
      <ConsentBanner policyPath="/cookies" />
    </>
  );

  it("remembers nothing after a refusal", async () => {
    const calls = await show(landing, ANSWERS);
    await click("Refuse");
    expect(hasCookie()).toBe(false);
    expect(calls.map(({ route }) => route)).not.toContain("POST affiliates/attribution");
  });

  it("shows the code on any page, and applies it in one tap without any cookie", async () => {
    window.history.replaceState(null, "", "/en/products/mug?ref=Anna");
    const calls = await show(<Welcome />, ANSWERS);
    expect(screen.getByText("Anna recommends us")).toBeDefined();
    await click("Apply the code");
    expect(calls.at(-1)).toMatchObject({ route: "POST cart/code", body: { code: "ANNA" } });
    expect(screen.getByText("The code ANNA applies to your cart")).toBeDefined();
    expect(hasCookie()).toBe(false);
  });

  it("credits the cart to the affiliate only once marketing is accepted", async () => {
    const calls = await show(landing, ANSWERS);
    expect(hasCookie()).toBe(false);
    await act(async () => consent.save(["marketing"], "1", 10));
    await screen.findByText("Anna recommends us");
    expect(hasCookie()).toBe(true);
    expect(calls.find(({ route }) => route === "POST affiliates/attribution")?.body).toMatchObject({
      cart_id: "cart_1",
      handle: "anna",
    });
  });
});

describe("the page of an affiliate", () => {
  const me = {
    ...{ name: "Anna", status: "ACTIVE", commission_rate: 0.125, codes: ["ANNA"] },
    link: "https://example.test/r/anna",
    payout_method: {
      available: [
        { name: "wallet", title: "Wallet", asks_email: true },
        { name: "bank", title: "Bank", asks_email: false },
      ],
      ...{ provider: null, ready: false, account: null },
    },
    totals: [{ currency_code: "eur", status: "PENDING", amount: 12 }],
    ...{ commissions: [], payouts: [] },
  };

  it("shows what was earned, and asks to sign in again before changing the account", async () => {
    const calls = await show(<AffiliatePortal />, {
      "GET affiliates/me": me,
      "POST affiliates/me/payout-method": 403,
    });
    expect(screen.getByText("Your commission: 12.5%")).toBeDefined();
    expect(screen.getByText(/€12.00/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Pay me with Bank" })).toBeDefined();
    await userEvent.type(screen.getByLabelText("Your email at Wallet"), "anna@example.test");
    await click("Pay me with Wallet");
    expect(calls.at(-1)!.body).toMatchObject({ provider: "wallet", email: "anna@example.test" });
    expect((await screen.findByRole("alert")).textContent).toMatch("sign in again");
  });
});
