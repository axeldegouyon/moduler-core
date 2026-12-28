import { describe, expect, it } from "vitest";
import type { ActiveModule } from "./modules.js";
import {
  baseConfig,
  checkSetup,
  newSetup,
  paymentProviderId,
  SetupError,
  storeUrl,
} from "./store-setup.js";

/** Return the problems of a changed setup, or an empty list when it is valid. */
const problemsOf = (change: (setup: any) => void): readonly string[] => {
  const setup = structuredClone(newSetup("sample"));
  change(setup);
  try {
    checkSetup(setup);
    return [];
  } catch (error) {
    if (error instanceof SetupError) return error.problems;
    throw error;
  }
};
const payment = (name: string): ActiveModule => ({
  family: "payment",
  name,
  title: name,
  purposes: [],
  receivesEvents: false,
  origins: {},
  pageLabels: null,
  methods: [],
  saveCard: null,
  payoutAccount: null,
  browserSettings: null,
});

describe("a new store", () => {
  it("opens in the language of its operator", () => {
    const setup = newSetup("sample", { defaultLocale: "fr" });
    expect(setup.locales).toEqual(["fr"]);
    expect(setup.regions[0]!.defaultLocale).toBe("fr");
  });
});

describe("checkSetup", () => {
  it.each<[string, (setup: any) => void]>([
    ["defaultRegion", (setup) => (setup.defaultRegion = "be")],
    ["defaultLocale", (setup) => (setup.defaultLocale = "de")],
    ["locales", (setup) => (setup.preparing = ["en"])],
    ["regions.0.vatRates.fr", (setup) => delete setup.regions[0].vatRates.fr],
    [
      "regions",
      (setup) =>
        setup.regions.push({ ...setup.regions[0], countries: ["pt"], vatRates: { pt: 23 } }),
    ],
    [
      "regions.1.countries",
      (setup) => setup.regions.push({ ...setup.regions[0], id: "copy", countries: ["fr"] }),
    ],
    ["regions.0.defaultLocale", (setup) => (setup.regions[0].defaultLocale = "de")],
    ["setup", (setup) => (setup.name = "A setting of another page")],
  ])("names what to correct: %s", (path, change) => {
    const problems = problemsOf(change);
    expect(problems).toHaveLength(1);
    expect(problems[0]!.startsWith(`${path}:`)).toBe(true);
  });
});

describe("baseConfig", () => {
  it("offers in each region the payments that are turned on", () => {
    const setup = newSetup("sample");
    const [europe] = setup.regions;
    setup.regions.push({ ...europe!, id: "be", paymentProviders: ["paypal", "stripe"] });
    const { regions } = baseConfig(setup, "store.example.com", [
      payment("stripe"),
      payment("system"),
    ]);
    expect(regions.map(({ paymentProviders }) => paymentProviders)).toEqual([
      ["stripe", "system"],
      ["stripe"],
    ]);
  });

  it("uses HTTPS everywhere but on the machine of a developer", () => {
    const at = (domain: string) => storeUrl(baseConfig(newSetup("sample"), domain, []));
    expect(at("store.example.com")).toBe("https://store.example.com");
    expect(at("localhost:3000")).toBe("http://localhost:3000");
  });
});

it("names a payment provider the way Medusa does", () => {
  expect(["stripe", "system"].map(paymentProviderId)).toEqual([
    "pp_stripe_stripe",
    "pp_system_default",
  ]);
});
