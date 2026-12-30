import { createHmac } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { OPERATOR } from "../operator.ts";

const { ADMIN_URL } = process.env;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** @param secret What the app of an operator keeps. @returns The code that it shows now. */
function codeOf(secret: string): string {
  const bits = [...secret].map((one) => LETTERS.indexOf(one).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const moment = Buffer.alloc(8);
  moment.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(moment).digest();
  const number = hash.readUInt32BE(hash.at(-1)! & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

/** @param page A page. Sign in for the first time, which sets up the second factor. */
async function signIn(page: Page): Promise<void> {
  await page.goto(ADMIN_URL!);
  await page.getByLabel("Email").fill(OPERATOR.email);
  await page.getByLabel("Password").fill(OPERATOR.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.locator("form button[type=submit]").click();
  await page.getByLabel("Code of the app").fill(codeOf(await page.locator("code").innerText()));
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Continue" }).click();
}

// One account, whose second factor is set up once: a single test does everything.
test("every page of the admin opens, those of the modules too", async ({ page }) => {
  test.skip(!ADMIN_URL, "the admin of a store that runs has an operator of its own");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`${page.url()} ${error.message}`));
  await signIn(page);
  const menu = page.getByRole("navigation").first();
  await expect(menu).toBeVisible();
  const read = () =>
    menu
      .getByRole("link")
      .evaluateAll((links) => links.map((one) => (one as HTMLAnchorElement).href));
  const seen = new Set<string>();
  for (const waiting = await read(); waiting.length > 0;) {
    const address = waiting.shift()!;
    if (seen.has(address)) continue;
    seen.add(address);
    await page.goto(address);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("main").getByRole("alert"), address).toHaveCount(0);
    // The pages of a section are in the menu once it is open.
    waiting.push(...(await read()));
  }
  expect(errors).toEqual([]);
  const paths = [...seen].map((address) => new URL(address).pathname);
  for (const module of [
    "product-physical/stock",
    "affiliates",
    "promotions",
    "reporting",
    "reviews",
  ]) {
    expect(paths).toContain(`/app/${module}`);
  }
});
