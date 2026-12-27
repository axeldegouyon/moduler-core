import { defineIntegration, z } from "@modulerjs/config";

/** Amazon CloudFront, when the domain of the store goes through it. */
export const cloudfront = defineIntegration({
  family: "cdn",
  name: "cloudfront",
  settings: z.strictObject({
    /** The distribution in front of the store, which serves this store only. */
    distributionId: z.string().regex(/^[A-Z0-9]+$/, "must be the id of a distribution"),
  }),
  /** The key of a user who can only invalidate the pages of this distribution. */
  secrets: () => ["CLOUDFRONT_ACCESS_KEY_ID", "CLOUDFRONT_SECRET_ACCESS_KEY"],
});
