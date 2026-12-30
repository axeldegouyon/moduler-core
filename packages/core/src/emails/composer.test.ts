import { describe, expect, it } from "vitest";
import type { StoreConfig } from "@moduler/contracts";
import { type EmailLayout, html } from "@moduler/contracts/email";
import { EmailCatalog, type EmailTemplate } from "./catalog.js";
import { EmailComposer } from "./composer.js";
import { plainLayout } from "./plain-layout.js";

const config = {
  identity: {
    name: "Sample & Co",
    domain: "example.com",
    timeZone: "Europe/Paris",
    supportEmail: "help@example.com",
    legalEntity: { name: "Sample SAS", address: "1 Sample Street", country: "fr" },
  },
} as unknown as StoreConfig;
const shipped = {
  order_number: 1001,
  first_name: "Anna",
  items: [{ title: "Mug <large>", quantity: 2 }],
  trackings: [{ carrier: "Post", number: "T-1", url: "https://post.example.com/T-1" }],
  status_url: "https://example.com/en/order-status#token=a",
  withdrawal_url: "https://example.com/en/withdrawal#token=b",
};

const catalog = new EmailCatalog();
const compose = (
  template: EmailTemplate,
  data: Record<string, unknown> = {},
  locale = "en",
  layout: EmailLayout = plainLayout,
) => new EmailComposer(config, layout, catalog).compose({ template, locale, data });

describe("EmailComposer", () => {
  it.each(catalog.names)("writes %s without leaving a placeholder, whatever is missing", (name) => {
    for (const locale of ["en", "fr"]) {
      const { subject, html, text } = compose(name, {}, locale);
      for (const part of [subject, html, text]) {
        expect(part).not.toMatch(/\{\w|undefined|null|Invalid/);
      }
    }
  });

  it("shows the parcel, the items, the order and the right to withdraw", () => {
    const { subject, text, html, replyTo } = compose("order_shipped", shipped);
    expect(subject).toBe("Your order 1001 is on its way");
    expect(replyTo).toBe("help@example.com");
    for (const words of [
      "Hello Anna,",
      "Post: T-1: https://post.example.com/T-1",
      "2 × Mug <large>",
      `Follow my order: ${shipped.status_url}`,
      `Withdraw from contract here: ${shipped.withdrawal_url}`,
    ]) {
      expect(text).toContain(words);
    }
    expect(html).toContain("Mug &lt;large&gt;");
    expect(html).toContain(`href="${shipped.status_url}"`);
    expect(html).toContain("Sample &amp; Co");
  });

  it("leaves out the paragraph of a value that is missing", () => {
    expect(compose("order_shipped", { ...shipped, first_name: null }).text).not.toContain("Hello");
  });

  it("never reads what a visitor typed as a mark, a link or a header", () => {
    const { subject, html, replyTo } = compose("contact_message", {
      name: "A\r\nBcc: x@example.com",
      reply_to: "visitor@example.com",
      message: "<img src=x>\n**bold** [click](https://evil.example.com) {store_name}",
    });
    expect(subject).toBe("Message from A Bcc: x@example.com");
    expect(replyTo).toBe("visitor@example.com");
    expect(html).toContain("&lt;img src=x&gt;<br");
    expect(html).toContain("**bold** [click](https://evil.example.com) {store_name}");
    expect(html).not.toContain('href="https://evil');
  });

  it("links to the web only", () => {
    const { html, text } = compose("order_shipped", {
      ...shipped,
      status_url: "javascript:alert(1)",
      trackings: [{ carrier: "Post", number: "T-1", url: "javascript:alert(1)" }],
    });
    expect(`${html}${text}`).not.toContain("javascript:");
    expect(text).toContain("Post: T-1");
  });

  it("writes the dates in the language of the reader", () => {
    const data = { withdrawn_at: "2026-01-05T10:00:00Z", withdrawn_by: "Anna", order_number: 7 };
    expect(compose("withdrawal_acknowledged", data, "fr-BE").text).toContain("5 janvier 2026");
  });

  it("writes a time where the store is, and says which zone it is", () => {
    const data = { withdrawn_at: "2026-01-05T23:30:00Z", withdrawn_by: "Anna", order_number: 7 };
    const { text } = compose("withdrawal_acknowledged", data);
    expect(text).toContain("January 6, 2026 at 12:30");
    expect(text).toContain("GMT+1");
  });

  it("tells the design which email it is, so that it can choose", () => {
    const layout: EmailLayout = ({ template }) => html`<p>${template}</p>`;
    expect(compose("order_shipped", shipped, "en", layout).html).toBe("<p>order_shipped</p>");
  });

  it("prefers the words of an operator", () => {
    const words = { subject: "Off it goes", body: "Bye **{order_number}**", action: "Look" };
    const request = { template: "order_shipped", locale: "en", data: shipped } as const;
    const { subject, html, text } = new EmailComposer(config, plainLayout, catalog).compose(
      request,
      words,
    );
    expect(subject).toBe("Off it goes");
    expect(html).toContain("<strong>1001</strong>");
    expect(text).toContain(`Look: ${shipped.status_url}`);
  });
});
