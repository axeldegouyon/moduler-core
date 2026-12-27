import { describe, expect, it, vi } from "vitest";
import { liveConfig, storeConfig } from "../testing/fixtures.js";
import { PageWarmer } from "./page-warmer.js";

const EUROPE = storeConfig().regions[0]!;
const catalog = {
  listCategories: async () => [{ handle: "lamps" }] as never,
  listBestSellers: async () => ["oak", "ash"],
};
const config = liveConfig({ setup: { locales: ["en", "fr"], regions: [EUROPE] } });
const page = () => Promise.resolve(new Response("<html>"));

describe("PageWarmer", () => {
  it("opens the most important pages first, in every language, a few at a time", async () => {
    const opened: string[] = [];
    let [now, most] = [0, 0];
    const http = vi.fn(async (url: string) => {
      opened.push(url);
      most = Math.max(most, ++now);
      await Promise.resolve();
      now -= 1;
      return page();
    });
    const warmer = new PageWarmer(catalog, config, "http://self", http as never);
    expect(await warmer.run()).toEqual({ opened: 8, failed: 0, skipped: 0 });
    expect(opened).toEqual(
      ["", "/categories/lamps", "/products/oak", "/products/ash"].flatMap((path) => [
        `http://self/en${path}`,
        `http://self/fr${path}`,
      ]),
    );
    expect(most).toBeLessThanOrEqual(4);
  });

  it("goes on after a page that fails, and stops when it takes too long", async () => {
    const http = vi
      .fn(page)
      .mockImplementationOnce(() => Promise.reject(new Error("down")))
      .mockImplementationOnce(() => Promise.resolve(new Response(null, { status: 500 })));
    let time = 0;
    const clock = () => (time += 15_000);
    const warmer = new PageWarmer(catalog, config, "http://self", http as never, clock);
    const report = await warmer.run();
    expect(report.failed).toBe(2);
    expect(report.skipped).toBeGreaterThan(0);
    expect(report.opened + report.failed + report.skipped).toBe(8);
  });
});
