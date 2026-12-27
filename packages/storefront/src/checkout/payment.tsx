"use client";

import type { PaymentRendererProps } from "@modulerjs/config/browser";
import { type ComponentType, lazy } from "react";
import type { ModuleLoader } from "../client/store.js";
import type { PublicConfig } from "../data/public-config.js";

type Renderer = ComponentType<PaymentRendererProps>;

/** The components that this package holds. Stripe is one, because subscriptions need it too. */
const OWN: Readonly<Record<string, Renderer>> = {
  // Stripe's script loads only at the payment step.
  stripe: lazy(() => import("./stripe.js")),
  system: lazy(() => import("./test-payment.js")),
};
/** The components of the modules, by folder: React needs the same one at each render. */
const loaded = new Map<string, Renderer>();

/**
 * Pick the components of a region's payment providers.
 *
 * @param providers The region's providers, in the order customers see.
 * @param payments The payment modules that have a component.
 * @param load Loads a module.
 * @param onlyCards Whether only a saved card can pay, as for a subscription.
 * @returns The providers that can be shown, with their component.
 */
export function renderersOf(
  providers: readonly string[],
  payments: PublicConfig["payments"],
  load: ModuleLoader,
  onlyCards: boolean,
): { provider: string; Renderer: Renderer }[] {
  return providers.flatMap((provider) => {
    const folder = payments[provider]?.folder;
    const Renderer = OWN[provider] ?? (folder && moduleRenderer(folder, load));
    return Renderer && (!onlyCards || provider === "stripe") ? [{ provider, Renderer }] : [];
  });
}

/** @param folder A module. @param load Loads it. @returns Its component, loaded when it shows. */
function moduleRenderer(folder: string, load: ModuleLoader): Renderer {
  const known = loaded.get(folder);
  if (known) return known;
  const renderer = lazy(() => load(folder) as Promise<{ default: Renderer }>);
  loaded.set(folder, renderer);
  return renderer;
}
