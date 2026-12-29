import type { ModuleAccount, ModuleFamily, SettingValues } from "@moduler/config";
import type { FirstState } from "./store.js";

/** A module that a store starts with, turned on. */
export type FirstModule = { family: ModuleFamily; name: string } & Partial<ModuleAccount>;

/** What the operator said when they opened the store. */
export interface StoreAnswers extends Pick<FirstState, "setup"> {
  settings?: SettingValues;
  /** The modules to turn on; only orders without payment by default. */
  modules?: readonly FirstModule[];
}
