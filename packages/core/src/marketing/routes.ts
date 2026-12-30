import {
  BROWSER_EVENTS,
  eventIdSchema,
  InvalidEventError,
  localeSchema,
  subjectIdSchema,
} from "@moduler/contracts";
import { z } from "zod";
import { type App, emailText, longText, readBody, shortText, tokenText } from "../http.js";
import { invalid, notFound } from "../platform/errors.js";

const policyText = z.string().regex(/^[A-Za-z0-9._-]{1,32}$/);
const consentSchema = z.strictObject({
  subject_id: subjectIdSchema,
  policy_version: policyText,
  purposes: z.strictObject({ ANALYTICS: z.boolean(), MARKETING: z.boolean() }),
});
const contactSchema = z.strictObject({
  email: emailText,
  locale: localeSchema,
  subject_id: subjectIdSchema,
  opt_in: z.boolean(),
  source: z.string().regex(/^[a-z0-9-]{1,32}$/),
  policy_version: policyText,
});
const messageSchema = z.strictObject({
  name: shortText,
  email: emailText,
  message: longText,
  locale: localeSchema,
  /** The same for a second click. */
  request_id: z.uuid(),
});
const eventSchema = z.strictObject({
  event_id: eventIdSchema,
  name: z.enum(BROWSER_EVENTS),
  subject_id: subjectIdSchema,
  properties: z.record(z.string(), z.unknown()),
  user_agent: z.string().max(512).optional(),
});

/** @param app Where the visitors say what they accept, and write to the store. */
export function marketingShopRoutes(app: App): void {
  app.post("/consent", async (c) => {
    const { subject_id, policy_version, purposes } = await readBody(c, consentSchema);
    const choice = { subjectId: subject_id, policyVersion: policy_version, purposes };
    await c.var.features.consents.record(choice);
    return c.body(null, 204);
  });
  app.post("/contacts", async (c) => {
    const { subject_id, opt_in, policy_version, ...contact } = await readBody(c, contactSchema);
    const choice = { subjectId: subject_id, optIn: opt_in, policyVersion: policy_version };
    await c.var.features.profiles.capture({ ...contact, ...choice });
    return c.body(null, 204);
  });
  app.post("/contact-messages", async (c) => {
    const { name, email, message, request_id } = await readBody(c, messageSchema);
    const { emails, db, config } = c.var.features;
    await emails.send(db, {
      template: "contact_message",
      to: config.identity.supportEmail,
      locale: config.defaultLocale,
      idempotencyKey: `contact:${request_id}`,
      data: { name, reply_to: email, message },
    });
    return c.body(null, 204);
  });
  /** Finds the cart of a reminder. */
  app.post("/cart-resume", async (c) => {
    const { token } = await readBody(c, z.strictObject({ token: tokenText }));
    const { links, carts } = c.var.features;
    const id = links.verify("cart-resume", token);
    if (!id || !(await carts.isOpen(id))) throw notFound("This cart is not open any more");
    return c.json({ cart_id: id });
  });
  app.post("/events", async (c) => {
    const event = await readBody(c, eventSchema);
    try {
      await c.var.features.events.publish({
        name: event.name,
        eventId: event.event_id,
        subjectId: event.subject_id,
        userAgent: event.user_agent ?? null,
        properties: event.properties as never,
      });
    } catch (error) {
      if (error instanceof InvalidEventError) throw invalid(error.message);
      throw error;
    }
    return c.body(null, 202);
  });
}
