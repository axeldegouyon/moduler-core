import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import { cart, fakeStoreApi, product, Store } from "../testing/fixtures.js";
import {
  BuyButtons,
  DeliveryEstimate,
  ProductProvider,
  SelectedPrice,
  TrustBar,
  unitPrice,
  useSelection,
  VariantPicker,
  VolumeTiers,
} from "./buy-area.js";
import { Faq, FaqItem } from "./content.js";
import { BundleContent, SafetyInfo } from "./product-details.js";

/** The option of a module: a gift costs one more euro, and needs a name. */
function GiftOption() {
  const { setChoice } = useSelection();
  const choose = (name: string) =>
    setChoice("gifts", {
      value: { name },
      isBlocked: !name,
      priceOf: (price) => ({ ...price, amount: price.amount + 1 }),
    });
  return (
    <>
      <button onClick={() => choose("")}>A gift</button>
      <button onClick={() => choose("Ana")}>For Ana</button>
      <button onClick={() => setChoice("gifts", null)}>No gift</button>
    </>
  );
}

/** Show a buy area with a fake store API. */
async function open(answers = {}, buttons: "add_to_cart" | "buy_now" | "both" = "add_to_cart") {
  const api = fakeStoreApi({
    "GET delivery-estimate": {
      methods: [
        {
          code: "STANDARD",
          name: "Standard",
          price: 4.9,
          currency_code: "eur",
          from: "2026-01-10",
          to: "2026-01-14",
        },
      ],
    },
    "POST cart/items": { cart },
    ...answers,
  });
  vi.stubGlobal("fetch", api.fetch);
  await act(async () =>
    render(
      <Store overrides={{ settings: { "cart.buttons": buttons } }}>
        <ProductProvider product={product}>
          <SelectedPrice />
          <VariantPicker />
          <VolumeTiers />
          <GiftOption />
          <TrustBar paymentMethods={["Visa", "PayPal"]} />
          <DeliveryEstimate />
          <BuyButtons />
        </ProductProvider>
      </Store>,
    ),
  );
  return api;
}

describe("unitPrice", () => {
  const [small] = product.variants;
  it("uses the best of the sale and the tier", () => {
    expect(unitPrice(small!, 2)!.amount).toBe(20);
    expect(unitPrice(small!, 3)!.amount).toBe(17);
    expect(unitPrice({ ...small!, tiers: [{ from: 2, amount: 21 }] }, 2)!.amount).toBe(20);
    expect(unitPrice({ ...small!, price: null }, 1)).toBeNull();
  });
});

describe("the buy area", () => {
  it("shows the old price, the saving and the lowest price of 30 days", async () => {
    await open();
    expect(screen.getByText("€20.00")).toBeDefined();
    expect(screen.getByText("€25.00").tagName).toBe("S");
    expect(screen.getByText("Save 20%")).toBeDefined();
    expect(screen.getByText("Lowest price of the last 30 days: €19.00")).toBeDefined();
  });

  it("says when and for how much it is delivered, and what the store promises", async () => {
    await open();
    expect(screen.getByText("Delivered between January 10 and January 14")).toBeDefined();
    expect(screen.getByText("Delivery from €4.90")).toBeDefined();
    expect(screen.getByText("Payment methods: Visa, PayPal")).toBeDefined();
    expect(screen.getByText("14 days to change your mind")).toBeDefined();
  });

  it("adds the chosen quantity", async () => {
    const { calls } = await open();
    await userEvent.click(screen.getByRole("radio", { name: /3 for €17.00/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(calls.at(-1)).toMatchObject({
      route: "POST cart/items",
      body: { variant_id: "variant_small", quantity: 3 },
    });
  });

  it("goes to the checkout with this product only", async () => {
    const { calls } = await open({}, "buy_now");
    expect(screen.queryByRole("button", { name: "Add to cart" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Buy now" }));
    expect(calls.at(-1)!.body).toMatchObject({ variant_id: "variant_small", buy_now: true });
    expect(useRouter().push).toHaveBeenCalledWith("/checkout");
  });

  it("offers both, and only one while there is nothing to buy", async () => {
    await open({}, "both");
    const names = () =>
      screen
        .getAllByRole("button")
        .map(({ textContent }) => textContent)
        .filter((name) => !name!.includes("ift") && name !== "For Ana");
    expect(names()).toEqual(["Add to cart", "Buy now"]);
    await userEvent.click(screen.getByRole("radio", { name: "Large" }));
    expect(names()).toEqual(["Out of stock"]);
  });

  it("does not sell what is out of stock", async () => {
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Large" }));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Out of stock" });
    expect(button.disabled).toBe(true);
  });

  it("follows the stock of now, which the page may show late", async () => {
    const stock = { variant_small: false, variant_large: true };
    await open({ "GET products/prod_1/stock": { in_stock: stock } });
    const button = () => screen.getAllByRole<HTMLButtonElement>("button").at(-1)!;
    expect(button()).toMatchObject({ textContent: "Out of stock", disabled: true });
    await userEvent.click(screen.getByRole("radio", { name: "Large" }));
    expect(button()).toMatchObject({ textContent: "Add to cart", disabled: false });
  });

  it("keeps the stock of the page when the one of now is unknown", async () => {
    const { calls } = await open();
    expect(calls.map(({ route }) => route)).toContain("GET products/prod_1/stock");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add to cart" }).disabled).toBe(
      false,
    );
  });

  it("follows what is chosen for a module: its price, and what it waits for", async () => {
    const { calls } = await open();
    const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Add to cart" });
    await userEvent.click(screen.getByRole("button", { name: "A gift" }));
    expect(screen.getByText("€21.00")).toBeDefined();
    expect(button().disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "For Ana" }));
    await userEvent.click(button());
    expect(calls.at(-1)!.body).toMatchObject({ choices: { gifts: { name: "Ana" } } });
    await userEvent.click(screen.getByRole("button", { name: "No gift" }));
    expect(screen.getByText("€20.00")).toBeDefined();
    await userEvent.click(button());
    expect(calls.at(-1)!.body).toMatchObject({ choices: {} });
  });

  it("says when something went wrong", async () => {
    await open({ "POST cart/items": 500 });
    await userEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(screen.getByRole("alert").textContent).toMatch("Something went wrong");
  });

  it("measures no visitor who made no choice", async () => {
    const { calls } = await open();
    await userEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(calls.map((call) => call.route)).not.toContain("POST events");
  });
});

describe("product details", () => {
  it("shows who makes the product and its warnings", () => {
    render(
      <Store>
        <SafetyInfo safety={product.safety} />
      </Store>,
    );
    expect(screen.getByText(/Oak Works/)).toBeDefined();
    expect(screen.getByText("Keep dry")).toBeDefined();
  });

  it("explains the saving of a bundle only when every price is known", () => {
    const components = [
      { product_id: "prod_1", title: "Wooden lamp", quantity: 2 },
      { product_id: "prod_2", title: "Bulb", quantity: 1 },
    ];
    const bundle = { ...product, variants: [{ ...product.variants[0]!, components }] };
    const show = (products: (typeof product)[]) => (
      <Store>
        <BundleContent bundle={bundle} products={products} />
      </Store>
    );
    const { rerender } = render(show([product, { ...product, id: "prod_2" }]));
    expect(screen.getByText("Save €40.00 compared with buying separately")).toBeDefined();
    rerender(show([product]));
    expect(screen.queryByText(/Save/)).toBeNull();
  });

  it("marks questions up for search engines", () => {
    const { container } = render(
      <Faq title="Questions">
        <FaqItem question="Is it oak?">Yes.</FaqItem>
      </Faq>,
    );
    const question = container.querySelector<HTMLElement>('[itemtype$="/Question"]')!;
    expect(within(question).getByText("Is it oak?").getAttribute("itemprop")).toBe("name");
    expect(question.querySelector('[itemtype$="/Answer"] [itemprop="text"]')!.textContent).toBe(
      "Yes.",
    );
  });
});
