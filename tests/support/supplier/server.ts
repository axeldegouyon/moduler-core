import { defineServer } from "@moduler/contracts";
import { SandboxSupplierAdapter } from "./adapter.js";
import supplierSandbox from "./index.js";

export * from "./adapter.js";

export default defineServer(
  supplierSandbox,
  ({ config, signingSecret }) =>
    new SandboxSupplierAdapter({
      callbackSecret: signingSecret,
      countries: config.regions.flatMap((region) => region.countries),
    }),
);
