import type { InstalledModule, ModuleDefinition } from "@moduler/contracts";
import { messagesFor, type SlotPart, SlotProvider, StoreProvider } from "@moduler/storefront";
import { createStorefront, type Storefront } from "@moduler/storefront/server";
import type { PaymentRendererProps } from "@moduler/contracts/browser";
import type { ShopEntry } from "@moduler/storefront/shop";
import { defineModule, newSetup, z } from "@moduler/contracts";
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { fakeStoreApi, sampleConfig } from "../contracts/index.js";

/** A payment that keeps cards, which subscriptions need. */
const bank = {
  definition: defineModule({
    ...{ family: "payment", name: "bank", title: "Bank" },
    ...{ settings: z.strictObject({}), methods: ["Visa"], keepsCards: true },
    forBrowser: () => ({}),
  }) as unknown as ModuleDefinition,
} satisfies InstalledModule;

/** What pays, in the browser. */
const loadModule = async () => ({
  default: ({ start }: PaymentRendererProps) => (
    <button onClick={() => void start()}>Pay by card</button>
  ),
});

/** A module, with what it adds to the shop. */
export interface OwnModule {
  definition: unknown;
  shop: ShopEntry;
  /** What it shows in the screens. */
  parts?: readonly SlotPart[];
  settings?: Record<string, unknown>;
  /** Whether it is turned on; it is by default. */
  isOn?: boolean;
}

/**
 * Open a shop that has one module.
 *
 * @param own The module.
 * @returns How to show something in it, and the storefront of its server.
 */
export function openShop(own: OwnModule) {
  const { definition, shop, parts = [], settings, isOn = true } = own;
  const module: InstalledModule = { definition: definition as ModuleDefinition };
  const { name } = module.definition;
  const [region] = newSetup("sample").regions;
  const config = sampleConfig({
    setup: { regions: [{ ...region!, countries: ["fr"], paymentProviders: ["bank"] }] },
    settings: { "identity.name": "Example", "checkout.disabled": false },
    modules: [{ module: bank }, ...(isOn ? [{ module, settings }] : [])],
  });
  /** @param answers What the backend answers, by path. */
  const storefront = (answers: Record<string, unknown> = {}): Storefront => {
    const known: Record<string, unknown> = {
      "/store/config": config,
      "/store/shop": { texts: {}, pictures: {} },
      "/store/categories": { categories: [] },
      "/store/pages": { pages: [] },
      ...answers,
    };
    vi.stubGlobal("fetch", async (input: URL | string) =>
      Response.json(known[new URL(String(input)).pathname] ?? {}),
    );
    const modules = [{ folder: name, entry: shop }];
    return createStorefront({ backendUrl: "http://backend.test", root: ".", modules });
  };
  /**
   * @param children What to show.
   * @param answers What the storefront answers to the browser, by route.
   * @param token What a link of an email carries.
   * @returns The requests that the browser made.
   */
  const show = async (children: ReactNode, answers = {}, token?: string) => {
    const publicConfig = await storefront().readPublicConfig();
    if (token) window.history.replaceState(null, "", `/en/page#token=${token}`);
    const api = fakeStoreApi(answers);
    vi.stubGlobal("fetch", api.fetch);
    await act(async () =>
      render(
        <StoreProvider
          config={publicConfig}
          locale="en"
          messages={{ ...messagesFor("en"), ...shop.texts?.en }}
          policyVersion="1"
          loadModule={loadModule}
        >
          <SlotProvider parts={parts}>{children}</SlotProvider>
        </StoreProvider>,
      ),
    );
    return api.calls;
  };
  return { storefront, show };
}
