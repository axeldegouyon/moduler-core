import { z } from "zod";
import {
  type App,
  idOf,
  idText,
  localeOf,
  longText,
  pageQuery,
  readBody,
  readQuery,
  shortText,
  tokenText,
} from "../http.js";
import { limit } from "../limits.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { MAX_REVIEW_PHOTOS } from "./reviews.js";

/** Twenty reviews with photos, in base64. */
export const REVIEWS_BODY = 60;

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

/** @param app Where the visitors read the reviews, and the customers write theirs. */
export function reviewShopRoutes(app: App): void {
  app.get("/products/:id/reviews", async (c) => {
    const { reviews, config } = c.var.features;
    if (!config.flags.reviews) return c.json({ reviews: [], count: 0, average: null });
    const schema = pageQuery.extend({ limit: z.coerce.number().int().min(1).max(50).default(10) });
    return c.json(await reviews.published(idOf(c), readQuery(c, schema)));
  });
  app.post("/reviews/lookup", limit("lookup"), async (c) => {
    const { token } = await readBody(c, z.strictObject({ token: tokenText }));
    const { reviews, config } = c.var.features;
    const lines = config.flags.reviews ? await reviews.open(token) : null;
    if (!lines) throw notFound("This review link is not valid");
    return c.json({ lines });
  });
  app.post("/reviews", async (c) => {
    const { token, reviews: submitted } = await readBody(c, submitSchema);
    const { reviews, config } = c.var.features;
    if (!config.flags.reviews) throw notAllowed("This store has no reviews any more");
    await reviews.submit(token, localeOf(c), submitted);
    return c.body(null, 201);
  });
}

/** @param app Where the operators read the reviews before they are shown. */
export function reviewAdminRoutes(app: App): void {
  app.get("/reviews", async (c) => {
    const schema = pageQuery.extend({
      status: z.enum(["PENDING", "PUBLISHED", "REJECTED"]).default("PENDING"),
    });
    const { reviews, products } = c.var.features;
    const found = await reviews.list(readQuery(c, schema));
    return c.json({ ...found, reviews: await products.titled(found.reviews) });
  });
  app.post("/reviews/:id", async (c) => {
    const schema = z.strictObject({ decision: z.enum(["PUBLISHED", "REJECTED"]) });
    const { decision } = await readBody(c, schema);
    await c.var.features.reviews.moderate(idOf(c), decision, c.var.operator.id);
    return c.body(null, 204);
  });
  app.delete("/reviews/:id", async (c) => {
    await c.var.features.reviews.remove([idOf(c)]);
    return c.body(null, 204);
  });
}
