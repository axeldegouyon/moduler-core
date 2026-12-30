import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  changeSettings,
  consentPurposes,
  defaultSettings,
  publicSettings,
  readSettings,
  SETTINGS,
  SettingsError,
  type SettingValues,
  settingValues,
  withSettings,
} from "./index.js";
import { defineModule } from "../modules.js";
import { sampleConfig, type SampleStore } from "@moduler/tests/contracts";

const base = (modules: SampleStore["modules"] = []) => sampleConfig({ modules });
/** A payment that keeps cards and pays affiliates. */
const bank = {
  definition: defineModule({
    family: "payment",
    name: "bank",
    title: "Bank",
    settings: z.strictObject({}),
    keepsCards: true,
    payoutAccount: "page",
  }),
};
const BANK = [{ module: bank }];
/** A payment that does neither. */
const WALLET = [
  {
    module: {
      definition: defineModule({
        family: "payment",
        name: "wallet",
        title: "Wallet",
        settings: z.strictObject({}),
      }),
    },
  },
];

/** Return the problems reported for a change, or an empty list when it is accepted. */
const problemsOf = (
  changes: SettingValues,
  modules?: SampleStore["modules"],
): readonly string[] => {
  try {
    changeSettings(base(modules), defaultSettings(), changes);
    return [];
  } catch (error) {
    if (error instanceof SettingsError) return error.problems;
    throw error;
  }
};

describe("the list of settings", () => {
  it("gives a type and a default to every one", () => {
    expect(SETTINGS.filter(({ type }) => type === undefined)).toEqual([]);
    expect(new Set(SETTINGS.map(({ key }) => key)).size).toBe(SETTINGS.length);
    const find = (key: string) => SETTINGS.find((setting) => setting.key === key);
    expect(find("returns.windowDays")).toEqual({
      key: "returns.windowDays",
      type: "number",
      isOptional: false,
      default: 14,
    });
    expect(find("payments.payLaterMinimum")).toMatchObject({ isOptional: true, default: null });
    expect(find("cart.secondCode")?.options).toEqual(["replace", "refuse"]);
    expect(find("consent.purposes")).toMatchObject({
      type: "choices",
      options: ["ANALYTICS", "MARKETING"],
    });
    expect(find("lifecycle.abandonedCartHours")?.type).toBe("numbers");
    expect(find("prices.rates")).toMatchObject({ type: "factors", default: {} });
    expect(find("prices.roundTo")?.type).toBe("amounts");
  });

  it("starts a store without checkout, with prices that someone types", () => {
    const { checkout, cart, prices } = defaultSettings();
    expect(checkout).toEqual({ disabled: true, oneClickBuy: false });
    expect(cart).toMatchObject({ buttons: "add_to_cart", page: true });
    expect(prices.method).toBe("price_per_currency");
  });

  it("writes every value of a new store, and reads the same settings back", () => {
    const values = settingValues(defaultSettings());
    expect(Object.keys(values)).toEqual(SETTINGS.map(({ key }) => key));
    expect(readSettings(values)).toEqual({ settings: defaultSettings(), refused: [] });
  });
});

describe("readSettings", () => {
  it("opens a store whose values are missing, unknown or no longer accepted", () => {
    const { settings, refused } = readSettings({
      "identity.name": "Other Store",
      "returns.windowDays": 7,
      "removed.setting": true,
    });
    expect(settings.identity.name).toBe("Other Store");
    expect(settings.returns.windowDays).toBe(14);
    expect(settings.checkout.oneClickBuy).toBe(false);
    expect(refused).toEqual(["returns.windowDays"]);
  });
});

describe("changeSettings", () => {
  it("changes what it is given and keeps the rest", () => {
    const first = changeSettings(base(), defaultSettings(), {
      "identity.name": " Other Store ",
      "invoices.notes": "No VAT",
      "payments.payLaterMinimum": 50,
    });
    const second = changeSettings(base(), first, {
      "returns.windowDays": 30,
      "payments.payLaterMinimum": null,
    });
    expect(second.identity.name).toBe("Other Store");
    expect(second.returns.windowDays).toBe(30);
    expect(second.payments.payLaterMinimum).toBeUndefined();
    expect(second.invoices.notes).toBe("No VAT");
    expect(first.returns.windowDays).toBe(14);
  });

  it.each<[string, SettingValues]>([
    ["returns.windowDays", { "returns.windowDays": 7 }],
    ["identity.supportEmail", { "identity.supportEmail": "nobody" }],
    ["lifecycle.abandonedCartHours", { "lifecycle.abandonedCartHours": [24, 1, 72] }],
    ["retention.eventDays", { "retention.eventDays": 10 }],
    ["retention.abandonedCartDays", { "retention.abandonedCartDays": 7 }],
    ["security.adminPasswordLength", { "security.adminPasswordLength": 6 }],
    ["__proto__.name", { "__proto__.name": "x" }],
  ])("names the setting it refuses: %s", (key, changes) => {
    expect(problemsOf(changes)).toHaveLength(1);
    expect(problemsOf(changes)[0]).toContain(key);
  });

  it("asks for a payment that keeps cards before a feature that charges a card later", () => {
    expect(problemsOf({ "checkout.oneClickBuy": true })).toEqual([
      "checkout.oneClickBuy: needs a payment that keeps cards",
    ]);
    expect(problemsOf({ "checkout.oneClickBuy": true }, WALLET)).toHaveLength(1);
    expect(problemsOf({ "checkout.oneClickBuy": true }, BANK)).toEqual([]);
  });

  it("opens the checkout only with a payment", () => {
    expect(problemsOf({ "checkout.disabled": false })).toEqual([
      "checkout.disabled: needs a payment that is turned on",
    ]);
    expect(problemsOf({ "checkout.disabled": false }, WALLET)).toEqual([]);
  });

  it("asks for a price rule that gives a price", () => {
    expect(problemsOf({ "prices.takeOff": { eur: 0.01 } })).toEqual([
      "prices.takeOff.eur: must be lower than the amount prices are rounded to",
    ]);
    expect(problemsOf({ "prices.takeOff": { eur: 0.01 }, "prices.roundTo": { eur: 1 } })).toEqual(
      [],
    );
    expect(problemsOf({ "prices.countries": { fr: 0 } })).toHaveLength(1);
    expect(problemsOf({ "prices.rates": { dollar: 1 } })).toHaveLength(1);
    // The sample store has one currency: there is nothing to convert.
    expect(problemsOf({ "prices.method": "converted" })).toEqual([]);
  });

  it("does not block the other changes once its module is removed", () => {
    const on = changeSettings(base(BANK), defaultSettings(), { "checkout.oneClickBuy": true });
    expect(changeSettings(base(), on, { "returns.windowDays": 30 }).returns.windowDays).toBe(30);
  });
});

describe("withSettings", () => {
  const settings = changeSettings(base(BANK), defaultSettings(), {
    "checkout.oneClickBuy": true,
    "payments.payLaterMinimum": 50,
  });

  it("completes the identity and the payments of the store", () => {
    const config = withSettings(base(BANK), settings);
    expect(config.identity).toMatchObject({ id: "sample-store", domain: "localhost:3000" });
    expect(config.identity.name).toBe("Sample Store");
    expect(config.payments).toEqual({ payLaterMinimum: 50 });
    expect(config.checkout.oneClickBuy).toBe(true);
  });

  it("keeps off what its payments cannot do", () => {
    const open = changeSettings(base(BANK), settings, { "checkout.disabled": false });
    expect(withSettings(base(BANK), open).checkout).toEqual({ disabled: false, oneClickBuy: true });
    expect(withSettings(base(WALLET), open).checkout.oneClickBuy).toBe(false);
    expect(withSettings(base(), open).checkout).toEqual({ disabled: true, oneClickBuy: false });
  });

  it("never shows to the storefront what protects the store", () => {
    const visible = publicSettings(defaultSettings());
    expect(Object.keys(visible)).not.toContain("security");
    expect(Object.keys(visible)).not.toContain("invoices");
    expect(Object.keys(visible)).not.toContain("prices");
  });

  it("asks visitors for what the features need", () => {
    const asked = (changes: SettingValues) =>
      consentPurposes(withSettings(base(), changeSettings(base(), defaultSettings(), changes)));
    expect(asked({})).toEqual([]);
    expect(asked({ "consent.purposes": ["MARKETING"] })).toEqual(["MARKETING"]);
  });
});
