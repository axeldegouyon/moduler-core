import {
  type FeatureRoutes,
  idOf,
  idText,
  limit,
  localeOf,
  longText,
  notFound,
  pageQuery,
  readBody,
  readQuery,
  shortText,
  tokenText,
} from "@moduler/core/module";
import { z } from "@moduler/sdk";
import { MAX_REVIEW_PHOTOS, type Reviews } from "./reviews.ts";

const submitSchema = z.object({
  token: tokenText,
  reviews: z
    .array(
      z.strictObject({
        line_id: idText,
        rating: z.number().int().min(1).max(5),
        title: shortText.optional(),
        body: longText,
        display_name: z.string().trim().min(1).max(60),
        publish_consent: z.boolean(),
        photos: z.array(z.base64()).max(MAX_REVIEW_PHOTOS).default([]),
      }),
    )
    .min(1)
    .max(20),
});

const statusQuery = pageQuery.extend({
  status: z.enum(["PENDING", "PUBLISHED", "REJECTED"]).default("PENDING"),
});
const shownQuery = pageQuery.extend({ limit: z.coerce.number().int().min(1).max(50).default(10) });

/** Where the visitors read the reviews, the customers write theirs and the operators check them. */
export const routes: FeatureRoutes<{ reviews: Reviews }> = {
  // Twenty reviews with photos, in base64.
  bodies: { "/store/reviews": 60 },
  shop(app, own) {
    app.get("/products/:id", async (c) =>
      c.json(await own(c).reviews.published(idOf(c), readQuery(c, shownQuery))),
    );
    app.post("/lookup", limit("lookup"), async (c) => {
      const { token } = await readBody(c, z.strictObject({ token: tokenText }));
      const lines = await own(c).reviews.open(token);
      if (!lines) throw notFound("This review link is not valid");
      return c.json({ lines });
    });
    app.post("/", async (c) => {
      const { token, reviews } = await readBody(c, submitSchema);
      await own(c).reviews.submit(token, localeOf(c), reviews);
      return c.body(null, 201);
    });
  },
  admin(app, own) {
    app.get("/", async (c) => {
      const found = await own(c).reviews.list(readQuery(c, statusQuery));
      const reviews = await c.var.features.products.titled(found.reviews);
      return c.json({ ...found, reviews });
    });
    app.post("/:id", async (c) => {
      const schema = z.strictObject({ decision: z.enum(["PUBLISHED", "REJECTED"]) });
      const { decision } = await readBody(c, schema);
      await own(c).reviews.moderate(idOf(c), decision, c.var.operator.id);
      return c.body(null, 204);
    });
    app.delete("/:id", async (c) => {
      await own(c).reviews.removeOne(idOf(c));
      return c.body(null, 204);
    });
  },
};
