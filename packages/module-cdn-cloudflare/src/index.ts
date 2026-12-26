import { defineIntegration, z } from "@modulerjs/config";

/** Cloudflare, when the domain of the store goes through it. */
export const cloudflare = defineIntegration({
  family: "cdn",
  name: "cloudflare",
  settings: z.strictObject({
    /** The zone of the store's domain. */
    zoneId: z.string().regex(/^[0-9a-f]{32}$/, "must be the 32 characters of a zone id"),
  }),
  /** A token that can only purge the cache of this zone. */
  secrets: () => ["CLOUDFLARE_API_TOKEN"],
});
