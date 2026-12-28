"use client";

import type { PaymentRendererProps } from "@moduler/config/browser";
import { type ComponentType, lazy } from "react";
import type { ModuleLoader } from "../client/store.js";
import type { PublicConfig } from "../data/public-config.js";

type Renderer = ComponentType<PaymentRendererProps>;

/** The components that this package holds. */
const OWN: Readonly<Record<string, Renderer>> = {
  system: lazy(() => import("./test-payment.js")),
};
/** The components of the modules, by folder: React needs the same one at each render. */
const loaded = new Map<string, Renderer>();

/**
 * Pick the components of a region's payment providers.
 *
 * @param providers The region's providers, in the order customers see.
 * @param config The payment modules that have a component, and those that keep cards.
 * @param load Loads a module.
 * @param onlyCards Whether only a saved card can pay, as for a subscription.
 * @returns The providers that can be shown, with their component.
 */
export function renderersOf(
  providers: readonly string[],
  { payments, cardKeepers }: Pick<PublicConfig, "payments" | "cardKeepers">,
  load: ModuleLoader,
  onlyCards: boolean,
): { provider: string; Renderer: Renderer }[] {
  return providers.flatMap((provider) => {
    const folder = payments[provider]?.folder;
    const Renderer = OWN[provider] ?? (folder && moduleRenderer(folder, load));
    return Renderer && (!onlyCards || provider in cardKeepers) ? [{ provider, Renderer }] : [];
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
