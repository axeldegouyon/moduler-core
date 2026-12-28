import {
  changeOf,
  hasChanges,
  inOrder,
  isOnAfter,
  NO_CHANGES,
  type StoreChanges,
  type StoreModule,
  type Theme,
  usedAfter,
  withModule,
  withoutModule,
  withoutPackage,
  withPackage,
} from "../changes";

const moduleOf = (family: StoreModule["family"], name: string, is_active = false): StoreModule => ({
  ...{ family, name, is_active, title: name, isSandbox: false, canPrepare: false },
  folder: name === "none" ? null : `local/modules/${family}-${name}`,
  ...{ fields: [], values: {}, secrets: [], problems: [], webhooks: [] },
});
const NO_EMAIL = moduleOf("email", "none");
const SMTP = moduleOf("email", "smtp", true);
const RESEND = moduleOf("email", "resend");
const NO_ANALYTICS = moduleOf("analytics", "none", true);
const [POSTHOG, META] = [moduleOf("analytics", "posthog"), moduleOf("analytics", "meta")];
const STRIPE = moduleOf("payment", "stripe", true);
const PAYPAL = moduleOf("payment", "paypal");
const MODULES = [NO_EMAIL, SMTP, RESEND, NO_ANALYTICS, POSTHOG, META, STRIPE, PAYPAL];
const theme = (name: string, isUsed: boolean): Theme => ({
  ...{ name, title: name, version: null, isUsed },
});
const THEMES = [theme("linen", true), theme("slate", false)];

/** Turn modules on, or off with a "-" in front of them, one after the other. */
const turn = (...choices: [StoreModule, boolean][]) =>
  choices.reduce<StoreChanges>(
    (changes, [one, is_active]) =>
      withModule(changes, { module: one, is_active, settings: {}, secrets: {} }),
    NO_CHANGES,
  );
const on = (changes: StoreChanges) =>
  MODULES.filter((one) => isOnAfter(changes, one, MODULES)).map(
    (one) => `${one.family}-${one.name}`,
  );

describe("the changes that wait", () => {
  it("say what the store will use", () => {
    const payments = ["payment-stripe"];
    expect(on(NO_CHANGES)).toEqual(["email-smtp", "analytics-none", ...payments]);
    // One email at a time, but as many analytics as the store wants.
    expect(on(turn([RESEND, true], [POSTHOG, true], [META, true]))).toEqual([
      ...["email-resend", "analytics-posthog", "analytics-meta", ...payments],
    ]);
    expect(on(turn([NO_EMAIL, true]))).toEqual(["email-none", "analytics-none", ...payments]);
    expect(on(turn([SMTP, false]))).toEqual(["email-none", "analytics-none", ...payments]);
    expect(on(turn([POSTHOG, true], [NO_ANALYTICS, true]))).toContain("analytics-none");
    expect(on(turn([NO_ANALYTICS, true], [POSTHOG, true]))).not.toContain("analytics-none");
  });

  it("keep the last choice, with the keys of those before", () => {
    const first = { module: SMTP, is_active: true, settings: { host: "a" }, secrets: { a: "1" } };
    const last = { ...first, settings: { host: "b" }, secrets: { b: "2" } };
    const changes = withModule(withModule(NO_CHANGES, first), last);
    expect(changes.modules).toEqual([{ ...last, secrets: { a: "1", b: "2" } }]);
    expect(changeOf(withoutModule(changes, SMTP), SMTP)).toBeUndefined();
    const update = { action: "update", name: "x", folder: "local/modules/x" } as const;
    const packages = withPackage(withPackage(NO_CHANGES, update), { ...update, action: "remove" });
    expect(packages.packages).toEqual([{ ...update, action: "remove" }]);
    expect(hasChanges(packages)).toBe(true);
    expect(hasChanges(withoutPackage(packages, "x"))).toBe(false);
  });

  it("turn a payment on before they turn the other one off", () => {
    const changes = turn([STRIPE, false], [PAYPAL, true]);
    expect(inOrder(changes).map(({ module: { name } }) => name)).toEqual(["paypal", "stripe"]);
  });

  it("say what can be removed", () => {
    expect(usedAfter(NO_CHANGES, MODULES, THEMES)).toEqual(
      new Set(["local/modules/email-smtp", "local/modules/payment-stripe", "local/themes/linen"]),
    );
    const changes = { ...turn([RESEND, true]), theme: THEMES[1]! };
    expect(usedAfter(changes, MODULES, THEMES)).toEqual(
      new Set(["local/modules/email-resend", "local/modules/payment-stripe", "local/themes/slate"]),
    );
  });
});
