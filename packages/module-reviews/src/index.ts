import { defineModule, eventFields, z } from "@moduler/sdk";
import { settings } from "./settings.ts";

/** What customers think of the products that they bought. An operator reads each review first. */
export default defineModule({
  family: "feature",
  name: "reviews",
  title: "Reviews",
  settings,
  addresses: { review: { fr: "avis", es: "opinion", de: "bewertung" } },
  events: { "review.requested": { properties: z.strictObject(eventFields.orderRef) } },
});
