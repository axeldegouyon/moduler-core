import {
  type AffiliatePayoutGateway,
  defineModule,
  defineServer,
  type InstalledModule,
  newSetup,
  defaultSettings,
  z,
} from "@modulerjs/config";
import type { ModuleRow, StoreState } from "../../../modules/settings/service";
import { ModuleRegistry } from "../module-registry";

const smtp = defineModule({
  family: "email",
  name: "smtp",
  title: "SMTP",
  settings: z.strictObject({ host: z.string(), port: z.number().default(587) }),
  secrets: ["password"],
});
const card = defineModule({
  family: "payment",
  name: "card",
  title: "Cards",
  settings: z.strictObject({}),
  secrets: ["key"],
  optionalSecrets: ["payoutKey"],
});
const built: unknown[] = [];
const modules: InstalledModule[] = [
  {
    definition: smtp as never,
    create: defineServer(smtp, (context) => {
      built.push(context);
      return { send: async () => undefined };
    }) as never,
  },
  {
    definition: card as never,
    create: defineServer(card, ({ secrets }) => ({
      createProvider: () => ({}),
      ...(secrets.payoutKey && { payouts: { provider: "STRIPE" } as AffiliatePayoutGateway }),
    })) as never,
  },
];
const keys = { encryption: "an encryption key", signing: "a signing key" };
const registry = new ModuleRegistry(modules, "example.com", keys);

const row = (over: Partial<ModuleRow> = {}): ModuleRow => ({
  family: "email",
  name: "smtp",
  is_active: true,
  settings: { host: "mail.example.com" },
  secrets: registry.seal({ password: "never shown" }),
  ...over,
});
const stateWith = (...rows: ModuleRow[]): StoreState => ({
  settings: defaultSettings(),
  setup: newSetup("sample-store"),
  modules: rows,
});

describe("ModuleRegistry", () => {
  it("keeps the keys encrypted, and changes them one by one", () => {
    const sealed = registry.changeSecrets(card as never, null, { key: "one", payoutKey: "two" });
    expect(sealed).not.toContain("one");
    const changed = registry.changeSecrets(card as never, sealed, { payoutKey: "" });
    expect(registry.open(changed)).toEqual({ key: "one" });
    expect(registry.changeSecrets(card as never, changed, {})).toBe(changed);
    expect(() => registry.changeSecrets(card as never, null, { other: "x" })).toThrow(
      "no key named other",
    );
    const elsewhere = new ModuleRegistry(modules, "example.com", { ...keys, encryption: "lost" });
    expect(() => elsewhere.open(sealed)).toThrow("MODULER_ENCRYPTION_KEY has changed");
    expect(elsewhere.tryOpen(sealed)).toEqual({});
  });

  it("describes the store with the modules that are on and complete", () => {
    const names = (...rows: ModuleRow[]) =>
      registry.config(stateWith(...rows)).config.modules.map(({ name }) => name);
    expect(names()).toEqual([]);
    expect(names(row())).toEqual(["smtp"]);
    expect(names(row({ is_active: false }))).toEqual([]);
    expect(names(row({ secrets: null }))).toEqual([]);
    expect(names(row({ name: "removed" }))).toEqual([]);
    const { config } = registry.config(stateWith(row({ family: "payment", name: "system" })));
    expect(config.modules).toEqual([]);
    expect(JSON.stringify(registry.config(stateWith(row())))).not.toContain("never shown");
  });

  it("builds the module in use with its account", () => {
    const state = stateWith(row());
    const { config } = registry.config(state);
    registry.buildActive("email", { state, config });
    expect(built.at(-1)).toMatchObject({
      settings: { host: "mail.example.com", port: 587 },
      secrets: { password: "never shown" },
      signingSecret: "a signing key",
    });
  });

  it("does nothing, and fails at nothing, in a family that has no module turned on", async () => {
    const count = built.length;
    for (const state of [stateWith(), stateWith(row({ is_active: false }))]) {
      const context = { state, config: registry.config(state).config };
      await registry.buildActive("email", context).send({} as never);
      await registry.buildActive("cdn", context).purge("all");
      const marketing = registry.buildActive("marketing", context);
      await marketing.identify({ email: "a@example.com", locale: "en" });
      expect(await marketing.listOptOuts(["a@example.com"])).toEqual([]);
      expect(await marketing.listUnengaged(["a@example.com"], new Date())).toEqual([]);
    }
    expect(built).toHaveLength(count);
  });

  it("still builds a payment that was turned off, for its refunds", () => {
    const secrets = registry.seal({ key: "one" });
    const off = row({ family: "payment", name: "card", is_active: false, settings: {}, secrets });
    const state = stateWith(off);
    const { config } = registry.config(state);
    expect(registry.build("payment", "card", { state, config })).toHaveProperty("createProvider");
    const empty = stateWith();
    expect(registry.build("payment", "card", { state: empty, config })).toBeNull();
  });
});
