import type { PaymentRendererProps } from "@moduler/contracts/browser";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cart, fakeStoreApi, Store, storeConfig } from "../testing/fixtures.js";
import { CartButton, CartDrawer, CartPage, CodeForm } from "../components/cart.js";
import { storeApi } from "../client/api.js";
import { useCart } from "../client/store.js";
import { useBeforePayment } from "../slots/slots.js";
import { Checkout, CheckoutReturn, OrderConfirmation } from "./checkout.js";
import { renderersOf } from "./payment.js";
import { startTrackers } from "../tracking/track.js";

/** The component of the payment that keeps cards. */
const loadBank = async () => ({
  default: ({ start, savesCard, payLabel }: PaymentRendererProps) => (
    <button onClick={() => void start()}>
      {payLabel} {savesCard ? "and keep the card" : ""}
    </button>
  ),
});

const ADDRESS = {
  first_name: "Ana",
  last_name: "Martin",
  address_1: "2 Rue Haute",
  address_2: "",
  postal_code: "69001",
  city: "Lyon",
  country_code: "fr",
  phone: "0600000000",
};
const DETAILED = { ...cart, email: "ana@example.test", address: ADDRESS };
const SHIPPED = { ...DETAILED, shipping_option_id: "so_std", shipping_total: 4.9, total: 44.9 };
const ORDER = {
  id: "order_1",
  order_number: 12,
  total: 44.9,
  currency_code: "eur",
  items: [{ product_id: "prod_1", quantity: 2 }],
  event_id: "event_1",
  status_url: "http://localhost:3000/en/order-status#token=t",
};
const option = { currency_code: "eur", from: "2026-01-10", to: "2026-01-14" };
const ANSWERS = {
  "GET cart": { cart, signed_in: false },
  "POST checkout/details": { cart: DETAILED },
  "GET checkout/shipping": {
    options: [
      { id: "so_exp", name: "Express", price: 12, ...option },
      { id: "so_std", name: "Standard", price: 4.9, ...option },
    ],
  },
  "POST checkout/shipping": { cart: SHIPPED },
  "POST checkout/payment": { provider: "system", amount: 44.9, currency: "eur", next: null },
  "POST checkout/complete": { status: "PLACED", order: ORDER, first: true },
};

async function open(answers = {}, page = <Checkout termsPath="/terms" />, settings = {}) {
  const api = fakeStoreApi({ ...ANSWERS, ...answers });
  vi.stubGlobal("fetch", api.fetch);
  await act(async () => render(<Store overrides={{ settings }}>{page}</Store>));
  return api;
}

/** Fill the first step and go on to the payment. */
async function fillDetails() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email"), "ana@example.test");
  await user.type(screen.getByLabelText("First name"), ADDRESS.first_name);
  await user.type(screen.getByLabelText("Last name"), ADDRESS.last_name);
  await user.type(screen.getByLabelText("Address"), ADDRESS.address_1);
  await user.type(screen.getByLabelText("Postal code"), ADDRESS.postal_code);
  await user.type(screen.getByLabelText("City"), ADDRESS.city);
  await user.type(screen.getByLabelText("Phone, for the carrier"), ADDRESS.phone);
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

const tracked = vi.fn();
// The trackers live as long as the page, so every test shares this one.
startTrackers([{ purposes: [], track: tracked }]);
beforeEach(() => {
  tracked.mockClear();
  vi.mocked(useRouter().replace).mockClear();
});

describe("Checkout", () => {
  it("shows the cart and no form while the store has no checkout", async () => {
    await open({}, undefined, { "checkout.disabled": true });
    const message = "The checkout is currently disabled. Please retry later.";
    expect(screen.getByText(message)).toBeDefined();
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.getByText("Wooden lamp")).toBeDefined();
  });

  it("lets a guest order, from the address to the thank-you page", async () => {
    const { calls } = await open();
    expect(screen.getByText("We accept Visa")).toBeDefined();
    await fillDetails();
    const details = calls.find((call) => call.route === "POST checkout/details")!;
    expect(details.body).toEqual({ email: "ana@example.test", address: ADDRESS });
    // The cheapest method is chosen, whatever the order of the list.
    expect(calls.find((call) => call.route === "POST checkout/shipping")!.body).toEqual({
      option_id: "so_std",
    });
    await userEvent.click(await screen.findByRole("button", { name: "Place the order" }));
    await waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/order-confirmed"));
    expect(tracked.mock.calls.flat()).toMatchObject([
      { name: "checkout.started", properties: { value: 40, currency: "eur" } },
      {
        name: "order.placed",
        eventId: "event_1",
        properties: {
          value: 44.9,
          currency: "eur",
          items: [{ product_id: "prod_1", quantity: 2 }],
        },
      },
    ]);
  });

  it("does not subscribe anyone to emails who did not ask", async () => {
    const { calls } = await open();
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: /offers and news/ }).checked,
    ).toBe(false);
    await fillDetails();
    expect(calls.map((call) => call.route)).not.toContain("POST contacts");
  });

  it("records the offer to receive emails when it is ticked", async () => {
    const { calls } = await open();
    await userEvent.click(screen.getByRole("checkbox", { name: /offers and news/ }));
    await fillDetails();
    expect(calls.find((call) => call.route === "POST contacts")!.body).toMatchObject({
      email: "ana@example.test",
      opt_in: true,
      policy_version: "1",
    });
  });

  it("counts a purchase once when the page is loaded again", async () => {
    await open(
      { "POST checkout/complete": { status: "PLACED", order: ORDER, first: false } },
      <CheckoutReturn />,
    );
    await waitFor(() => expect(useRouter().replace).toHaveBeenCalled());
    expect(tracked).not.toHaveBeenCalled();
  });

  it("offers to pay again when the bank refused", async () => {
    await open(
      { "POST checkout/complete": { status: "UNPAID", refusal: "declined" } },
      <CheckoutReturn />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch("nothing was charged");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/checkout");
  });

  it("waits while the store is already placing the order", async () => {
    let attempt = 0;
    const complete = () =>
      ++attempt === 1 ? 409 : { status: "PLACED", order: ORDER, first: true };
    await open({ "POST checkout/complete": complete }, <CheckoutReturn />);
    await waitFor(() => expect(useRouter().replace).toHaveBeenCalled(), { timeout: 2000 });
    expect(attempt).toBe(2);
  });

  it("says that the bank still examines the payment, and keeps the cart", async () => {
    await open(
      { "POST checkout/complete": { status: "PENDING", first: false } },
      <CheckoutReturn />,
    );
    await waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/order-confirmed"));
    expect(tracked).not.toHaveBeenCalled();
    const last = { "GET checkout/order": { order: null, is_pending: true } };
    await open(last, <OrderConfirmation />);
    expect(screen.getByText(/Your bank is still checking your payment/)).toBeDefined();
  });

  it("never lets anyone pay another total than the one of the page", async () => {
    let known: object = cart;
    const { calls } = await open({
      "GET cart": () => ({ cart: known, signed_in: false }),
      "POST checkout/payment": 409,
    });
    await fillDetails();
    known = SHIPPED;
    const total = () => calls.filter(({ route }) => route === "GET cart").length;
    const before = total();
    await userEvent.click(await screen.findByRole("button", { name: "Place the order" }));
    expect((await screen.findByRole("alert")).textContent).toMatch("has changed");
    expect(total()).toBe(before + 1);
    expect(calls.map(({ route }) => route)).not.toContain("POST checkout/complete");
  });

  it("asks for the address again when another tab ordered and left a new cart", async () => {
    await open({ "POST checkout/payment": 409 });
    await fillDetails();
    await userEvent.click(await screen.findByRole("button", { name: "Place the order" }));
    expect(await screen.findByLabelText("Address")).toBeDefined();
  });

  it("goes to the page of the provider when the payment has one", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, origin: "http://localhost:3000", assign });
    const next = { kind: "page", url: "https://bank.test/pay" };
    const { calls } = await open({ "POST checkout/payment": { next } });
    await fillDetails();
    await userEvent.click(await screen.findByRole("button", { name: "Place the order" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(next.url));
    expect(calls.map(({ route }) => route)).not.toContain("POST checkout/complete");
    vi.unstubAllGlobals();
  });

  it("asks nothing for an order that costs nothing", async () => {
    const free = { cart: { ...SHIPPED, total: 0 } };
    const { calls } = await open({ "POST checkout/shipping": free });
    await fillDetails();
    await userEvent.click(await screen.findByRole("button", { name: "Place the order" }));
    await waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/order-confirmed"));
    expect(calls.map(({ route }) => route)).not.toContain("POST checkout/payment");
    expect(screen.queryByRole("button", { name: "Place the order" })).toBeNull();
  });

  it("says that nothing can be delivered there", async () => {
    await open({ "GET checkout/shipping": { options: [] } });
    await fillDetails();
    expect(
      await screen.findByText("No delivery method is available for this address."),
    ).toBeDefined();
    expect(screen.queryByRole("heading", { name: "Payment" })).toBeNull();
  });

  it("keeps an empty cart out", async () => {
    await open({ "GET cart": { cart: null, signed_in: false } });
    expect(screen.getByText("Your cart is empty.")).toBeDefined();
  });
});

describe("a card", () => {
  const regions = storeConfig().regions.map((region) => ({
    ...region,
    paymentProviders: ["bank"],
  }));
  const pay = async (isSignedIn: boolean) => {
    const api = fakeStoreApi({ ...ANSWERS, "GET cart": { cart, signed_in: isSignedIn } });
    vi.stubGlobal("fetch", api.fetch);
    await act(async () =>
      render(
        <Store overrides={{ setup: { regions } }} loadModule={loadBank}>
          <Checkout termsPath="/terms" />
        </Store>,
      ),
    );
    await fillDetails();
    const button = await screen.findByRole("button", { name: /€44.90/ });
    const box = screen.queryByRole("checkbox", { name: /card/ });
    if (box) await userEvent.click(box);
    await userEvent.click(button);
    return api.calls.at(-1)!.body;
  };

  it("is kept when a customer who is signed in asks for it", async () => {
    expect(await pay(true)).toEqual({ provider: "bank", saves_card: true, total: 44.9 });
  });

  it("is never kept for a guest, who has no account for it", async () => {
    expect(await pay(false)).toEqual({ provider: "bank", saves_card: false, total: 44.9 });
  });
});

describe("a module that needs something before the payment", () => {
  /** It asks for a signature, and keeps the card. */
  function Signature() {
    const [isSigned, setSigned] = useState(false);
    useBeforePayment({
      needsCard: true,
      run: async () => {
        if (!isSigned) return "Sign first";
        await storeApi("gifts/signature", { method: "POST" });
        return null;
      },
    });
    return <button onClick={() => setSigned(true)}>Sign</button>;
  }

  it("goes first, and only leaves the payments that keep the card", async () => {
    const regions = storeConfig().regions.map((region) => ({
      ...region,
      paymentProviders: ["bank", "system"],
    }));
    const api = fakeStoreApi({ ...ANSWERS, "GET cart": { cart, signed_in: true } });
    vi.stubGlobal("fetch", api.fetch);
    const parts = [{ name: "checkout.payment", folder: "gifts", Component: Signature }];
    await act(async () =>
      render(
        <Store overrides={{ setup: { regions } }} loadModule={loadBank} parts={parts}>
          <Checkout termsPath="/terms" />
        </Store>,
      ),
    );
    await fillDetails();
    const pay = await screen.findByRole("button", { name: /and keep the card/ });
    expect(screen.queryByRole("button", { name: "Place the order" })).toBeNull();
    await userEvent.click(pay);
    expect(screen.getByRole("alert").textContent).toBe("Sign first");
    expect(api.calls.map((call) => call.route)).not.toContain("POST checkout/payment");

    await userEvent.click(screen.getByRole("button", { name: "Sign" }));
    await userEvent.click(pay);
    expect(api.calls.slice(-2).map((call) => call.route)).toEqual([
      "POST gifts/signature",
      "POST checkout/payment",
    ]);
  });

  it("can only be paid by card", () => {
    const payments = { wallet: { folder: "payment-wallet", settings: {} } };
    const bank = { folder: "payment-bank", settings: {} };
    const config = { payments: { ...payments, bank }, cardKeepers: { bank: "Bank" } };
    const pick = (providers: string[], onlyCards: boolean) =>
      renderersOf(providers, config, vi.fn(), onlyCards).map(({ provider }) => provider);
    expect(pick(["wallet", "bank"], true)).toEqual(["bank"]);
    expect(pick(["wallet", "bank", "unknown"], false)).toEqual(["wallet", "bank"]);
  });
});

describe("OrderConfirmation", () => {
  it("thanks the customer and links to the order", async () => {
    await open(
      { "GET checkout/order": { order: ORDER, is_pending: false } },
      <OrderConfirmation />,
    );
    expect(screen.getByText("Your order number is 12.")).toBeDefined();
    expect(screen.getByRole("link").getAttribute("href")).toBe(ORDER.status_url);
  });

  it("says so when there is no order", async () => {
    await open({ "GET checkout/order": { order: null, is_pending: false } }, <OrderConfirmation />);
    expect(screen.getByText("There is no recent order on this device.")).toBeDefined();
  });
});

describe("the cart", () => {
  const OpenCart = () => {
    const { setOpen } = useCart();
    return <button onClick={() => setOpen(true)}>Open</button>;
  };

  it("changes quantities and shows what is missing for free delivery", async () => {
    const { calls } = await open(
      { "POST cart/items/item_1": { cart: { ...cart, items: [] } } },
      <>
        <OpenCart />
        <CartDrawer />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText("€10.00 more for free delivery")).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Add one Wooden lamp" }));
    expect(calls.at(-1)).toMatchObject({ route: "POST cart/items/item_1", body: { quantity: 3 } });
    expect(screen.getByText("Your cart is empty.")).toBeDefined();
  });

  it("leads to its page only when the store has one", async () => {
    const shown = async (settings: object) => {
      const { unmount } = render(
        <Store overrides={{ settings: settings as Record<string, unknown> }}>
          <OpenCart />
          <CartButton />
          <CartDrawer />
        </Store>,
      );
      await act(async () => undefined);
      await userEvent.click(screen.getByRole("button", { name: "Open" }));
      const names = screen.queryAllByRole("link").map(({ textContent }) => textContent);
      const isShown = screen.queryByRole("button", { name: /Your cart/ }) !== null;
      unmount();
      return { hasPage: names.includes("View cart"), isShown };
    };
    vi.stubGlobal("fetch", fakeStoreApi(ANSWERS).fetch);
    expect(await shown({})).toEqual({ hasPage: true, isShown: true });
    expect(await shown({ "cart.page": false })).toEqual({ hasPage: false, isShown: true });
    expect((await shown({ "cart.buttons": "buy_now" })).isShown).toBe(false);
  });

  it("goes on to the checkout when it has no page", async () => {
    await open({}, <CartPage />, { "cart.page": false });
    expect(useRouter().replace).toHaveBeenCalledWith("/checkout");
  });

  it("asks for the cart that waited once the customer is back in the shop", async () => {
    const answers = { "GET cart": { cart, has_kept: true }, "POST cart/kept": { cart } };
    const { calls } = await open(answers, <CartButton />);
    expect(calls.map(({ route }) => route)).toEqual(["GET cart", "POST cart/kept"]);
  });

  it("says why a code is refused", async () => {
    await open({ "POST cart/code": { cart, reason: "EXPIRED" } }, <CodeForm cart={cart} />);
    await userEvent.type(screen.getByRole("textbox"), "SPRING");
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("alert").textContent).toBe("This code has expired.");
  });

  it("opens the cart of a reminder and removes its token from the address", async () => {
    window.history.replaceState(null, "", "/cart#token=abc");
    const { calls } = await open({ "POST cart/resume": { cart } }, <CartPage />);
    expect(screen.getByText("We have brought your cart back.")).toBeDefined();
    expect(calls.find((call) => call.route === "POST cart/resume")!.body).toEqual({ token: "abc" });
    expect(window.location.hash).toBe("");
  });
});
