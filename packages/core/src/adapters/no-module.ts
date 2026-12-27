import type { ModuleAdapters, SingleFamily } from "@modulerjs/config";

/**
 * What the store uses in a family that has no module turned on. Each one accepts everything and
 * does nothing, so that the rest of the code never asks whether there is a service.
 */
export const NO_ADAPTERS: Readonly<Pick<ModuleAdapters, SingleFamily>> = {
  email: { send: async () => undefined },
  marketing: {
    identify: async () => undefined,
    setSubscription: async () => undefined,
    track: async () => undefined,
    listUnengaged: async () => [],
    listOptOuts: async () => [],
    erase: async () => undefined,
  },
  cdn: { purge: async () => undefined },
};
