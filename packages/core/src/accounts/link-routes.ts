import { z } from "zod";
import {
  type App,
  emailText,
  localeOf,
  originOf,
  readBody,
  type Request,
  tokenText,
} from "../http.js";
import { limit } from "../limits.js";
import type { Audience } from "./link-sign-in.js";

/**
 * Add the two routes of a sign-in with a link: `/sign-in` sends the link, and `/sign-in/confirm`
 * gives the token of the session, with how many days it lasts.
 *
 * @param app Where they go.
 * @param audienceOf Gives who signs in there.
 */
export function signInRoutes(app: App, audienceOf: (c: Request) => Audience): void {
  app.post("/sign-in", limit("sign-in"), async (c) => {
    const { email } = await readBody(c, z.object({ email: emailText }));
    await c.var.features.signIn.request(audienceOf(c), email, localeOf(c));
    return c.body(null, 202);
  });
  app.post("/sign-in/confirm", limit("sign-in"), async (c) => {
    const { token } = await readBody(c, z.object({ token: tokenText }));
    const audience = audienceOf(c);
    const session = await c.var.features.signIn.confirm(audience, token, originOf(c));
    return c.json({ token: session, days: audience.sessionDays });
  });
}
