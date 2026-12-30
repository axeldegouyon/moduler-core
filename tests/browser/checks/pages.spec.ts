import AxeBuilder from "@axe-core/playwright";
import { isPagePath } from "@moduler/contracts";
import { expect, type Page, test } from "@playwright/test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { addMugToCart, fillDetails, newEmail, refuseTrackers } from "./shopper.ts";

const PAGES = [
  "/",
  "/fr",
  "/categories/tableware",
  "/products/stoneware-mug",
  "/products/breakfast-set",
  "/bundles/breakfast-set",
  "/article",
  "/article/choose-a-mug",
  "/contact-us",
  "/privacy-policy",
  "/cart",
  "/order-status",
  "/withdrawal",
  "/privacy-request",
  "/account/sign-in",
  "/affiliates/sign-in",
  "/no-such-page",
];

/** @param page A page. Check it against WCAG 2.2 AA, and that nothing is cut on its side. */
async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const path of PAGES) {
  test(`${path} is accessible and raises no error`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().includes("status of 404")) {
        errors.push(message.text());
      }
    });
    page.on("response", (response) => {
      const isPicture = response.request().resourceType() === "image";
      if (isPicture && !response.ok()) errors.push(`${response.status()} ${response.url()}`);
    });
    await page.goto(path);
    // With the privacy banner, then without it.
    await expect(page.getByRole("button", { name: /^(Refuse|Refuser)$/ })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: /^(Refuse|Refuser)$/ }).click();
    await expectAccessible(page);
    expect(errors).toEqual([]);
  });
}

test("the cart and every step of the checkout are accessible", async ({ page }) => {
  await addMugToCart(page);
  await expectAccessible(page);
  await page.getByRole("dialog").getByRole("link", { name: "Checkout" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expectAccessible(page);
  await fillDetails(page, newEmail());
  await expect(page.getByRole("button", { name: "Place the order" })).toBeVisible();
  await expectAccessible(page);
});

test("a product page shows the stock of now, or its own when that is unknown", async ({ page }) => {
  const stock = "**/api/store/products/*/stock";
  const buy = page.locator(".mk-add button").first();
  const [answer] = await Promise.all([
    page.waitForResponse(stock),
    page.goto("/products/stoneware-mug"),
  ]);
  expect(answer.headers()["cache-control"]).toBe("private, no-store");
  const { in_stock: inStock } = (await answer.json()) as { in_stock: Record<string, boolean> };
  expect(Object.values(inStock)).toContain(true);
  await expect(buy).toBeEnabled();

  const soldOut = Object.fromEntries(Object.keys(inStock).map((id) => [id, false]));
  await page.route(stock, (route) => route.fulfill({ json: { in_stock: soldOut } }));
  await page.reload();
  await expect(buy).toHaveText("Out of stock");
  await expect(buy).toBeDisabled();

  await page.route(stock, (route) => route.abort());
  await page.reload();
  await expect(buy).toBeEnabled();
});

test("the keyboard reaches the content first and can choose an option", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "phones have no keyboard");
  await page.goto("/products/stoneware-mug");
  await refuseTrackers(page);
  await page.reload();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to the content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#content")).toBeFocused();
  await page.getByRole("radio", { name: "Sand" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Slate" })).toBeChecked();
});

test("nothing is loaded from another site before a choice is made", async ({ page, baseURL }) => {
  const others: string[] = [];
  page.on("request", (request) => {
    const { origin, protocol } = new URL(request.url());
    if (protocol.startsWith("http") && origin !== new URL(baseURL!).origin) {
      others.push(request.url());
    }
  });
  await page.goto("/products/stoneware-mug");
  await expect(page.getByRole("button", { name: "Refuse" })).toBeVisible();
  expect(others).toEqual([]);
});

test("the catalog speaks the language of the page", async ({ page }) => {
  await page.goto("/fr/produits/tasse-en-gres");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tasse en grès");
  await expect(page.getByRole("group", { name: "Couleur" }).getByText("Ardoise")).toBeVisible();
  await page.getByRole("button", { name: "Refuser" }).click();
  await page.getByRole("button", { name: "Ajouter au panier" }).first().click();
  await expect(page.getByRole("dialog").getByText("Tasse en grès")).toBeVisible();
});

test("a visitor finds the language they chose again", async ({ page }) => {
  await page.goto("/products/stoneware-mug");
  await page.getByRole("link", { name: "Français" }).click();
  await expect(page).toHaveURL(/\/fr\/produits\/tasse-en-gres$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await page.goto("/");
  await expect(page).toHaveURL(/\/fr$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("the home page follows the browser of the visitor, and is never kept", async ({ request }) => {
  const open = (language: string) =>
    request.get("/", { headers: { "accept-language": language }, maxRedirects: 0 });
  const french = await open("fr-CA,en;q=0.5");
  expect([french.status(), french.headers().location]).toEqual([307, "/fr"]);
  const english = await open("en");
  expect(english.status()).toBe(200);
  for (const answer of [french, english]) {
    expect(answer.headers()["cache-control"]).toBe("private, no-store");
  }
});

test("another way to write an address leads to the right one", async ({ request, baseURL }) => {
  const target = async (path: string) => {
    const answer = await request.get(path, { maxRedirects: 0 });
    return [answer.status(), answer.headers().location];
  };
  expect(await target("/en/products/stoneware-mug")).toEqual([301, "/products/stoneware-mug"]);
  expect(await target("/fr/products/tasse-en-gres")).toEqual([301, "/fr/produits/tasse-en-gres"]);
  expect(await target("/fr/produits/stoneware-mug")).toEqual([308, "/fr/produits/tasse-en-gres"]);
  expect((await request.get(`${baseURL}//evil.test`)).url()).toBe(`${baseURL}/evil.test`);
});

test("no page of the admin can take an address of the store", () => {
  const app = join(process.env.STORE_FOLDER!, "apps/storefront/src/app");
  const inside = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "(modules)")
      .flatMap(({ name }) =>
        // A group of pages has no part of its own in the addresses. Those of the modules are in the
        // definitions of the modules.
        name.startsWith("(") ? inside(join(folder, name)) : [name],
      );
  const names = [...inside(app), ...inside(join(app, "[locale]"))].filter(
    (name) => !name.startsWith("["),
  );
  expect(names).toContain("checkout");
  expect(names.filter((name) => isPagePath(name))).toEqual([]);
});

test("search engines get the pages in every language and the right rules", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/products/stoneware-mug");
  expect(sitemap).toContain('hreflang="fr"');
  expect(sitemap).not.toContain("/checkout");
  const page = await (await request.get("/products/stoneware-mug")).text();
  expect(page).toContain('rel="canonical"');
  expect(page).toContain('"@type":"Product"');
  const checkout = await (await request.get("/checkout")).text();
  expect(checkout).toMatch(/<meta name="robots" content="noindex/);
});

test("the browser gets the security headers and no way to the backend", async ({ request }) => {
  const answer = await request.get("/");
  expect(answer.headers()).toMatchObject({
    "content-security-policy": expect.stringContaining("frame-ancestors 'none'"),
    "x-content-type-options": "nosniff",
  });
  expect(answer.headers()).not.toHaveProperty("x-powered-by");
  expect((await request.get("/api/store/admin/orders")).status()).toBe(404);
  expect((await request.get("/api/store/%2e%2e/admin/orders")).status()).toBe(404);
});
