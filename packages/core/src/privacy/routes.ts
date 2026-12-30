import { localeSchema } from "@moduler/contracts";
import { z } from "zod";
import { type App, emailText, readBody, tokenText } from "../http.js";
import { limit } from "../limits.js";
import { notFound } from "../platform/errors.js";

const requestSchema = z.strictObject({
  email: emailText,
  kind: z.enum(["EXPORT", "ERASE"]),
  locale: localeSchema,
});

/** @param app Where people ask for their data. They confirm it from an email. */
export function privacyShopRoutes(app: App): void {
  app.post("/privacy-requests", limit("sign-in"), async (c) => {
    const { email, kind, locale } = await readBody(c, requestSchema);
    await c.var.features.privacy.request(email, kind, locale);
    return c.body(null, 202);
  });
  app.post("/privacy-requests/confirm", limit("sign-in"), async (c) => {
    const { token } = await readBody(c, z.strictObject({ token: tokenText }));
    const result = await c.var.features.privacy.confirm(token);
    if (!result) throw notFound("This link is not valid");
    return c.json(result);
  });
}
