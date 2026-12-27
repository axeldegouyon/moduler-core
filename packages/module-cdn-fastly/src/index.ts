import { defineIntegration, z } from "@modulerjs/config";

/** Fastly, when the domain of the store goes through it. The service serves this store only. */
export const fastly = defineIntegration({
  family: "cdn",
  name: "fastly",
  settings: z.strictObject({
    /** The service in front of the store. */
    serviceId: z.string().regex(/^[A-Za-z0-9]+$/, "must be the id of a service"),
  }),
  /** A token that can only purge, by label, the cache of this service. */
  secrets: () => ["FASTLY_API_TOKEN"],
  pageLabels: { header: "Surrogate-Key", separator: " " },
});
