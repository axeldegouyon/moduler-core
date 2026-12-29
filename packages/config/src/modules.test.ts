import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  checkAccount,
  defineModule,
  defineServer,
  describeActive,
  findModule,
  moduleFolder,
} from "./modules.js";
import { consentPurposes } from "./settings.js";
import { sampleConfig, sampleContext } from "./testing.js";

const counter = defineModule({
  family: "analytics",
  name: "visitCounter",
  title: "Visit counter",
  settings: z.strictObject({ site: z.string().default("main"), replays: z.boolean().optional() }),
  secrets: ["token"],
  optionalSecrets: ["spareToken"],
  purposes: ({ replays }) => (replays ? ["ANALYTICS"] : []),
  origins: ({ site }) => ({ script: [`https://${site}.example.com`] }),
  forBrowser: ({ site }) => ({ site }),
});
const server = defineServer(counter, ({ secrets }) => ({
  purpose: null,
  send: async () => (secrets.token ? { status: "SENT" } : { status: "RETRY" }),
}));

describe("defineModule", () => {
  it("refuses a name that would mix with others", () => {
    const named = (name: string) => () =>
      defineModule({ family: "analytics", name, title: name, settings: z.strictObject({}) });
    expect(named("google-tag")).toThrow("camel case");
    expect(named("webhook")).toThrow("name of Moduler");
    expect(named("none")).toThrow("name of Moduler");
  });
});

describe("checkAccount", () => {
  it("completes the settings of an account", () => {
    expect(checkAccount(counter, { settings: {}, secrets: { token: "t" } })).toEqual({
      settings: { site: "main" },
      problems: [],
    });
  });

  it("names what is missing or wrong, without the value of a key", () => {
    const { problems } = checkAccount(counter, {
      settings: { site: 3 },
      secrets: { token: " ", spareToken: "do-not-show" },
    });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^site: /);
    expect(problems[1]).toBe("token: is required");
    expect(problems.join()).not.toContain("do-not-show");
  });
});

describe("a module that is turned on", () => {
  const module = { definition: counter, create: server };

  it("shows its public part only, as plain data", () => {
    const active = describeActive(module, { site: "eu" }, { countries: ["fr"] });
    expect(structuredClone(active)).toEqual({
      family: "analytics",
      name: "visitCounter",
      title: "Visit counter",
      purposes: [],
      receivesEvents: true,
      origins: { script: ["https://eu.example.com"] },
      pageLabels: null,
      methods: [],
      keepsCards: false,
      payoutAccount: null,
      browserSettings: { site: "eu" },
    });
  });

  it("decides what visitors are asked", () => {
    const asked = (settings: object) =>
      consentPurposes(sampleConfig({ modules: [{ module, settings: { ...settings } }] }));
    expect(asked({})).toEqual([]);
    expect(asked({ replays: true })).toEqual(["ANALYTICS"]);
  });

  it("has a folder named after its family and its name", () => {
    expect(moduleFolder(module.definition)).toBe("analytics-visit-counter");
  });

  it("is found by its family and its name", () => {
    const config = sampleConfig({ modules: [{ module }] });
    expect(findModule(config, "analytics")?.name).toBe("visitCounter");
    expect(findModule(config, "analytics", "other")).toBeUndefined();
    expect(findModule(config, "cdn")).toBeUndefined();
  });

  it("receives its account", async () => {
    const context = sampleContext(counter, { secrets: { token: "t" } });
    expect(context.settings.site).toBe("main");
    await expect(server(context as never).send({} as never)).resolves.toEqual({ status: "SENT" });
    expect(() => sampleContext(counter)).toThrow("token: is required");
  });
});
