import type { EmailContent, EmailLayout } from "@moduler/contracts/email";
import { join } from "node:path";
import { beforeAll, describe, expect, inject, it } from "vitest";

const email: EmailContent = {
  template: "order_shipped",
  locale: "ar",
  direction: "rtl",
  subject: "Order <1001>",
  text: [{ type: "paragraph", content: ["Hello ", { type: "strong", content: ["Anna"] }] }],
  button: { label: "Follow", url: "https://example.com/order" },
  parcels: [
    { label: "Post: T-1", url: "https://post.example.com" },
    { label: "Post: T-2", url: null },
  ],
  items: [{ title: "Mug & saucer", quantity: 2 }],
  legalLinks: [{ label: "Withdraw", url: "https://example.com/withdrawal" }],
  store: {
    name: "Sample",
    url: "https://example.com",
    company: "Sample SAS",
    address: "1 Sample Street",
  },
};

/** @returns The page that a mailbox shows. */
const open = (layout: EmailLayout, over: Partial<EmailContent> = {}) =>
  new DOMParser().parseFromString(layout({ ...email, ...over }).toString(), "text/html");

describe.each(inject("themes"))("the emails of the theme $name", ({ folder }) => {
  let layout: EmailLayout;
  beforeAll(async () => {
    const file = join(folder, "email/index.ts");
    layout = ((await import(/* @vite-ignore */ file)) as { default: EmailLayout }).default;
  });

  it("show everything the email holds", () => {
    const page = open(layout);
    expect(page.title).toBe("Order <1001>");
    expect([page.documentElement.lang, page.documentElement.dir]).toEqual(["ar", "rtl"]);
    const text = page.body.textContent;
    for (const words of ["Hello Anna", "Post: T-2", "Mug & saucer", "2", "Sample SAS"]) {
      expect(text).toContain(words);
    }
    const links = [...page.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    for (const url of ["order", "withdrawal"])
      expect(links).toContain(`https://example.com/${url}`);
    expect(links).toContain("https://post.example.com");
  });

  it("need no script, no stylesheet and no picture from elsewhere", () => {
    const page = open(layout);
    expect(page.querySelectorAll("script, link, iframe")).toHaveLength(0);
    const pictures = [...page.querySelectorAll("img")].map(({ src }) => new URL(src).origin);
    expect(pictures.filter((origin) => origin !== email.store.url)).toEqual([]);
  });

  it("show nothing for what an email does not have", () => {
    const page = open(layout, { button: null, parcels: [], items: [], legalLinks: [] });
    expect(page.body.textContent).not.toMatch(/undefined|null|false/);
    const links = [...page.querySelectorAll("a")].map((link) => new URL(link.href).href);
    expect(links.filter((href) => href !== `${email.store.url}/`)).toEqual([]);
  });
});
