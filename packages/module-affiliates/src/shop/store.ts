import { useStore as useAnyStore } from "@moduler/sdk/storefront";
import type { SHOP } from "../i18n/index.ts";

/** The names of the texts of the module in the shop. */
export type OwnText = keyof (typeof SHOP)["en"];

/** @returns The store, with the texts of the module. */
export const useStore = () => useAnyStore<OwnText>();
