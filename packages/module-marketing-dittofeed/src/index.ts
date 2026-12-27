import { defineIntegration, z } from "@modulerjs/config";

/** Dittofeed, which sends the campaigns to the people who agreed. */
export const dittofeedMarketing = defineIntegration({
  family: "marketing",
  name: "dittofeed",
  settings: z.strictObject({
    url: z.url(),
    workspaceId: z.string().min(1),
    /** Opt-in subscription group of every marketing message; `npm run campaigns` creates it. */
    marketingGroupId: z.uuidv4("must be a version 4 UUID, which `uuidgen` makes"),
  }),
  secrets: () => ["DITTOFEED_WRITE_KEY", "DITTOFEED_ADMIN_KEY"],
});
