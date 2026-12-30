import {
  defineModule,
  type InstalledModule,
  type ModuleDefinition,
  type SettingValues,
  type StoreConfig,
  type StoreSetupInput,
  z,
} from "@moduler/contracts";
import { sampleConfig, type SampleStore } from "@moduler/tests/contracts";
import { messagesFor } from "../i18n/index.js";
import type { ReactNode } from "react";
import { type ModuleLoader, StoreProvider } from "../client/store.js";
import type { LiveConfig } from "../data/live-config.js";
import { type SlotPart, SlotProvider } from "../slots/slots.js";
import { toPublicConfig } from "../data/public-config.js";

export { account, cart, fakeStoreApi, IMAGE, product } from "@moduler/tests/contracts";

/** A module with a part on the server, unless it only runs in the browser. */
const install = (definition: ModuleDefinition, hasServer = true): InstalledModule => ({
  definition,
  ...(hasServer && { create: (() => ({})) as unknown as InstalledModule["create"] }),
});

/** An advertising tool that also receives the events on the server. */
export const ads = install(
  defineModule({
    family: "analytics",
    name: "ads",
    title: "Ads",
    settings: z.strictObject({ account: z.string() }),
    purposes: () => ["MARKETING"],
    origins: () => ({ script: ["https://ads.example.test"], frame: ["https://ads.example.test"] }),
    forBrowser: (settings) => settings,
  }) as unknown as ModuleDefinition,
);
/** An analytics tool that counts everyone, and records those who agree. */
export const stats = install(
  defineModule({
    family: "analytics",
    name: "stats",
    title: "Stats",
    settings: z.strictObject({ site: z.string(), replays: z.boolean().default(false) }),
    purposes: ({ replays }) => (replays ? ["ANALYTICS"] : []),
    origins: () => ({ connect: ["https://stats.example.test"] }),
    forBrowser: (settings) => settings,
  }) as unknown as ModuleDefinition,
);
/** A payment with a component of its own. */
export const wallet = install(
  defineModule({
    family: "payment",
    name: "wallet",
    title: "Wallet",
    settings: z.strictObject({}),
    methods: ["Wallet"],
    origins: () => ({ script: ["https://pay.example.test"], frame: ["https://pay.example.test"] }),
    forBrowser: (settings) => settings,
  }) as unknown as ModuleDefinition,
);
/** Cards, which subscriptions need. */
const bank = install(
  defineModule({
    family: "payment",
    name: "bank",
    title: "Bank",
    settings: z.strictObject({ key: z.string().default("pk_example") }),
    methods: ["Visa"],
    keepsCards: true,
    origins: () => ({ script: ["https://bank.example.test"] }),
    forBrowser: (settings) => settings,
  }) as unknown as ModuleDefinition,
);
/** Orders without money. */
export const system = install(
  defineModule({
    family: "payment",
    name: "system",
    title: "Test",
    settings: z.strictObject({}),
    methods: ["Visa"],
  }) as unknown as ModuleDefinition,
);
/** A CDN that forgets pages by label. */
export const labels = install(
  defineModule({
    family: "cdn",
    name: "labels",
    title: "Labels",
    settings: z.strictObject({}),
    pageLabels: { header: "X-Labels", separator: "," },
  }) as unknown as ModuleDefinition,
);

/** A feature of the sample store, which only has screens. */
export const gifts = install(
  defineModule({
    ...{ family: "feature", name: "gifts", title: "Gifts" },
    settings: z.strictObject({ paper: z.string().default("red") }),
    forBrowser: (settings) => settings,
    purposes: () => ["MARKETING"],
    addresses: { gift: { fr: "cadeau" } },
  }) as unknown as ModuleDefinition,
  false,
);
const FEATURES: NonNullable<SampleStore["modules"]> = [{ module: gifts }];

/** What differs from the sample store. The modules are added to its payments. */
export type Overrides = SampleStore & {
  /** The features that are on; one by default. */
  features?: NonNullable<SampleStore["modules"]>;
};

/** The payments of the sample store. */
const PAYMENTS: NonNullable<SampleStore["modules"]> = [{ module: system }, { module: bank }];
const vatRates = { fr: 20, de: 19, be: 21 };
const SETUP: Partial<StoreSetupInput> = {
  regions: [
    {
      id: "eu",
      name: "Europe",
      currency: "eur",
      countries: ["fr", "de"],
      vatRates,
      defaultLocale: "en",
      paymentProviders: ["system"],
    },
    {
      id: "be",
      name: "Belgium",
      currency: "eur",
      countries: ["be"],
      vatRates,
      defaultLocale: "fr-BE",
      paymentProviders: ["system"],
    },
  ],
  defaultRegion: "eu",
  locales: ["en", "fr", "fr-BE"],
  defaultLocale: "en",
};
const SETTINGS: SettingValues = {
  "identity.name": "Example",
  "identity.supportEmail": "help@example.test",
  "identity.legalEntity.name": "Example SAS",
  "identity.legalEntity.address": "1 Rue Haute, Lyon",
};
const CARD_SETTINGS = { "checkout.oneClickBuy": true };
const OPEN = { "checkout.disabled": false };

/** @param overrides What differs. @returns The config of a store with every feature on. */
export function storeConfig({ features = FEATURES, ...overrides }: Overrides = {}): StoreConfig {
  const modules = overrides.modules ?? PAYMENTS;
  const hasCards = modules.some(({ module }) => module === bank);
  const canPay = modules.some(({ module }) => module.definition.family === "payment");
  return sampleConfig({
    ...overrides,
    modules: [...modules, ...features],
    setup: { ...SETUP, ...overrides.setup },
    settings: {
      ...SETTINGS,
      ...(canPay && OPEN),
      ...(hasCards && CARD_SETTINGS),
      ...overrides.settings,
    },
  });
}

/** @param overrides What differs. @returns The config as the server side of the storefront has it. */
export function liveConfig(overrides: Overrides = {}): Pick<LiveConfig, "read"> {
  return { read: async () => storeConfig(overrides) };
}

/** Wraps a component with the store it needs. */
export function Store(props: {
  children: ReactNode;
  locale?: string;
  overrides?: Overrides;
  loadModule?: ModuleLoader;
  /** What the modules show in the screens. */
  parts?: readonly SlotPart[];
}) {
  const { children, locale = "en", overrides, loadModule, parts = [] } = props;
  return (
    <StoreProvider
      config={toPublicConfig(storeConfig(overrides))}
      locale={locale}
      messages={messagesFor(locale)}
      policyVersion="1"
      loadModule={loadModule}
    >
      <SlotProvider parts={parts}>{children}</SlotProvider>
    </StoreProvider>
  );
}
