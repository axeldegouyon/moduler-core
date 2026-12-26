import { CAMPAIGN_NAMES, type StoreConfig } from "@modulerjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderEmail } from "./render.js";
import { DittofeedMarketing } from "./server.js";

const GROUP = "5f0c1d3e-1111-4222-8333-444455556666";
const env = {
  DITTOFEED_WRITE_KEY: "Basic a",
  DITTOFEED_ADMIN_KEY: "b",
  MODULER_SIGNING_SECRET: "c",
};
const sender = {
  storeName: "Sample & Co",
  storeUrl: "https://example.com",
  fromAddress: "store@example.com",
  supportEmail: "help@example.com",
  locales: ["en", "fr"],
  defaultLocale: "en",
};
const settings = {
  url: "http://dittofeed:3000",
  workspaceId: "ws",
  marketingGroupId: GROUP,
};
const config = {
  identity: {
    id: "sample",
    name: "Sample",
    domain: "example.com",
    supportEmail: "help@example.com",
  },
  locales: ["en", "fr"],
  defaultLocale: "en",
  email: {},
  integrations: [{ family: "marketing", name: "dittofeed", settings }],
} as unknown as StoreConfig;

/** A Dittofeed that keeps what it is sent. */
function fakeDittofeed(existing: { journeys?: object[]; groups?: object[] } = {}) {
  const saved: { path: string; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = new URL(String(input)).pathname.replace("/api/admin/", "").replace(/\/$/, "");
    if (init?.method === "PUT") {
      saved.push({ path, body: JSON.parse(String(init.body)) });
      return Response.json({ id: `${path}-${saved.length}` });
    }
    if (path === "subscription-groups") return Response.json(existing.groups ?? []);
    return Response.json({ journeys: existing.journeys ?? [] });
  });
  return saved;
}

afterEach(() => vi.restoreAllMocks());

describe("renderEmail", () => {
  it.each(CAMPAIGN_NAMES)("writes %s in every language", (name) => {
    const { subject, body } = renderEmail(name, sender);
    for (const text of [subject, body]) {
      expect(text).toContain('{% when "fr" %}');
      // No placeholder is left, and every Liquid tag is closed.
      expect(text.replace(/\{\{.*?\}\}|\{%.*?%\}/gs, "")).not.toMatch(/[{}]/);
      expect(text.match(/\{% (if|case|for) /g)?.length).toBe(
        text.match(/\{% end(if|case|for) /g)?.length,
      );
    }
  });

  it("lets people unsubscribe, and escapes the values", () => {
    const { body } = renderEmail("cart_abandoned", sender);
    expect(body).toContain("{{ e.coupon_code | escape }}");
    expect(body).toContain("unsubscribe_link");
    expect(body).toContain('href="{{ e.resume_url | escape }}"');
    expect(body).toContain("Sample &amp; Co");
  });
});

/** @returns The journeys that were saved, with the settings of their message. */
const journeysIn = (saved: ReturnType<typeof fakeDittofeed>) =>
  saved
    .filter(({ path }) => path === "journeys")
    .map(({ body }) => ({
      status: body.status,
      group: (body.definition as { nodes: { subscriptionGroupId?: string }[] }).nodes[0]!
        .subscriptionGroupId,
    }));

describe("the setup of Dittofeed", () => {
  const setup = () => new DittofeedMarketing({ config, env }).setup();

  it("leaves campaigns to the operator, for the people who agreed", async () => {
    const saved = fakeDittofeed();
    const report = await setup();
    expect(report.created).toEqual([...CAMPAIGN_NAMES]);
    expect(report.toStart).toEqual([...CAMPAIGN_NAMES]);
    expect(saved.filter(({ path }) => path === "subscription-groups")).toMatchObject([
      { body: { type: "OptIn", id: GROUP } },
    ]);
    for (const journey of journeysIn(saved)) {
      expect(journey).toEqual({ status: "NotStarted", group: GROUP });
    }
  });

  it("keeps the emails the store already has", async () => {
    const saved = fakeDittofeed({
      journeys: CAMPAIGN_NAMES.map((name) => ({ id: name, name: `moduler.${name}` })),
      groups: [{ id: GROUP, name: "Offers", type: "OptIn" }],
    });
    expect((await setup()).created).toEqual([]);
    expect(new Set(saved.map(({ path }) => path))).toEqual(new Set(["user-properties"]));
  });

  it("refuses a marketing group that takes people who did not agree", async () => {
    fakeDittofeed({ groups: [{ id: GROUP, name: "Default", type: "OptOut" }] });
    await expect(setup()).rejects.toThrow("opt-in");
  });
});
