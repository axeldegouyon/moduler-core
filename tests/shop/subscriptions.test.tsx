import subscriptionsModule from "@moduler/module-subscriptions";
import shop from "@moduler/module-subscriptions/shop";
import {
  AccountPage,
  BuyButtons,
  CartPage,
  Checkout,
  ProductProvider,
  SelectedPrice,
} from "@moduler/storefront";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import AccountSubscriptions from "../../packages/module-subscriptions/src/shop/slots/account.js";
import Interval from "../../packages/module-subscriptions/src/shop/slots/cart.line.js";
import Mandate from "../../packages/module-subscriptions/src/shop/slots/checkout.payment.js";
import Option from "../../packages/module-subscriptions/src/shop/slots/product.options.js";
import { LinkedSubscription } from "../../packages/module-subscriptions/src/shop/subscriptions.js";
import { account, cart, product } from "../contracts/index.js";
import { openShop } from "./open.js";

const parts = [
  { name: "cart.line", folder: "subscriptions", Component: Interval },
  { name: "checkout.payment", folder: "subscriptions", Component: Mandate },
  { name: "account", folder: "subscriptions", Component: AccountSubscriptions },
];
const own = { definition: subscriptionsModule, shop, parts, settings: { discountPercent: 10 } };
const { show } = openShop(own);
const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

const SUBSCRIPTION = {
  ...{ id: "subs_1", status: "ACTIVE", title: "Wooden lamp", variant_id: "variant_small" },
  ...{ quantity: 1, interval_days: 30, intervals_days: [30, 60], next_renewal_on: "2026-02-05" },
  ...{ is_last_delivery: false, amount: 22.9, currency_code: "eur" },
  ...{ shipping_address_id: "addr_1", card_id: "pm_1" },
};

describe("the choice of an interval", () => {
  const sold = (intervals: number[]) => ({ ...product, extras: { subscriptions: { intervals } } });
  const buyArea = (shown: typeof product) => (
    <ProductProvider product={shown}>
      <SelectedPrice />
      <Option context={null as never} product={shown} />
      <BuyButtons />
    </ProductProvider>
  );
  const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Add to cart" });

  it("is never made in advance, and asks to sign in", async () => {
    await show(buyArea(sold([30, 60])));
    const option = screen.getByRole<HTMLInputElement>("radio", { name: /Subscribe and save/ });
    expect(option.checked).toBe(false);
    await userEvent.click(option);
    expect(screen.getByText(/€18.00, charged every 30 days/)).toBeDefined();
    expect(screen.getByText("€18.00")).toBeDefined();
    expect(screen.getByRole("link", { name: "Sign in to subscribe" })).toBeDefined();
    expect(button().disabled).toBe(true);
  });

  it("goes with what a signed-in customer adds to the cart", async () => {
    const calls = await show(buyArea(sold([30, 60])), {
      "GET cart": { cart: null, signed_in: true },
      "POST cart/items": { cart },
    });
    await userEvent.click(screen.getByRole("radio", { name: /Subscribe and save/ }));
    await userEvent.selectOptions(screen.getByRole("combobox"), "60");
    await userEvent.click(button());
    expect(calls.at(-1)!.body).toMatchObject({ choices: { subscriptions: { interval_days: 60 } } });
  });

  it("is only there for a product that has intervals, in a store that has subscriptions", async () => {
    await show(buyArea(product));
    expect(screen.queryByText(/Subscribe/)).toBeNull();
  });

  it("is not there while the module is off", async () => {
    await openShop({ ...own, isOn: false }).show(buyArea(sold([30])));
    expect(screen.queryByText(/Subscribe/)).toBeNull();
  });
});

describe("a cart with a subscription", () => {
  const choices = { subscriptions: { interval_days: 30 } };
  const items = [{ ...cart.items[0]!, quantity: 1, unit_price: 18, choices }];

  it("says how often it comes", async () => {
    await show(<CartPage />, { "GET cart": { cart: { ...cart, items }, signed_in: true } });
    expect(screen.getByText(/every 30 days/i)).toBeDefined();
  });

  it("needs an explicit agreement, whose text is sent as shown", async () => {
    const priced = { ...cart, items, total: 22.9 };
    const address = {
      ...{ first_name: "Ana", last_name: "Martin", address_1: "2 Rue Haute", address_2: "" },
      ...{ postal_code: "69001", city: "Lyon", country_code: "fr", phone: "0600000000" },
    };
    const known = { ...priced, email: "ana@example.test", address };
    const option = { currency_code: "eur", from: "2026-01-10", to: "2026-01-14", price: 4.9 };
    const calls = await show(<Checkout termsPath="/terms" />, {
      "GET cart": { cart: priced, signed_in: true },
      "GET account": { account: { ...account, addresses: [] } },
      "POST checkout/details": { cart: known },
      "GET checkout/shipping": { options: [{ id: "so_std", name: "Standard", ...option }] },
      "POST checkout/shipping": {
        cart: { ...known, shipping_option_id: "so_std", shipping_total: 4.9 },
      },
      "POST checkout/payment": { next: null },
    });
    const routes = () => calls.map(({ route }) => route);
    const answers = {
      ...{ Email: known.email, "First name": address.first_name, "Last name": address.last_name },
      ...{ Address: address.address_1, "Postal code": address.postal_code, City: address.city },
      "Phone, for the carrier": address.phone,
    };
    for (const [label, text] of Object.entries(answers)) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
    }
    await click("Continue");
    const agreement = await screen.findByRole("checkbox", { name: /€22.90 every 30 days/ });
    await userEvent.click(await screen.findByRole("button", { name: "Pay by card" }));
    expect(screen.getByRole("alert").textContent).toMatch("Agree to the automatic payments");
    expect(routes()).not.toContain("POST checkout/payment");
    await userEvent.click(agreement);
    await click("Pay by card");
    const sent = calls.find(({ route }) => route === "POST subscriptions/agreement")!;
    expect(sent.body.cart_id).toBe("cart_1");
    expect(sent.body.mandate_text).toMatch(/^I authorise Example to charge this card €22.90/);
    expect(routes().at(-1)).toBe("POST checkout/payment");
  });
});

describe("the account", () => {
  const answers = {
    "GET account": { account },
    "GET subscriptions": { subscriptions: [SUBSCRIPTION] },
  };

  it("cancels a subscription online, after a second click", async () => {
    const calls = await show(<AccountPage />, answers);
    const routes = () => calls.map(({ route }) => route);
    expect(screen.getByText("Next payment on February 5, 2026: €22.90")).toBeDefined();
    await click("Cancel my subscription");
    expect(routes()).not.toContain("POST subscriptions/subs_1/cancel");
    await click("Yes, cancel it");
    expect(routes()).toContain("POST subscriptions/subs_1/cancel");
  });

  it("says that the next delivery is the last one, and how to keep it", async () => {
    const ending = (intervals_days: number[]) => ({
      ...answers,
      "GET subscriptions": {
        subscriptions: [{ ...SUBSCRIPTION, is_last_delivery: true, intervals_days }],
      },
    });
    const intervals = () =>
      [...screen.getByLabelText<HTMLSelectElement>("Every").options].map(({ value }) => value);
    await show(<AccountPage />, ending([60, 90]));
    expect(screen.getByText(/This is the last delivery/).textContent).toMatch(
      "Choose another interval to keep it.",
    );
    expect(intervals()).toEqual(["30", "60", "90"]);
    cleanup();
    await show(<AccountPage />, ending([]));
    expect(screen.getByText(/This is the last delivery/).textContent).not.toMatch("Choose");
    expect(intervals()).toEqual(["30"]);
  });

  it("asks nothing for a module that is off", async () => {
    const calls = await openShop({ ...own, isOn: false }).show(<AccountPage />, answers);
    expect(calls.map(({ route }) => route)).not.toContain("GET subscriptions");
  });
});

it("skips a delivery from an email, without signing in", async () => {
  const calls = await show(
    <LinkedSubscription />,
    { "POST subscriptions/link": { subscription: SUBSCRIPTION } },
    "abc",
  );
  await click("Skip the next delivery");
  expect(calls.at(-1)!.body).toEqual({ token: "abc", action: "skip" });
  expect(screen.getByRole("status").textContent).toBe("Your subscription is up to date.");
});
