import { z } from "zod";
import { type App, idOf, readBody, type Request, shortText } from "../http.js";
import { invalid } from "../platform/errors.js";

const endpointSchema = z.strictObject({
  url: z.string().max(2000),
  event_types: z.array(shortText).min(1).max(100),
  purpose: z.enum(["OPERATIONS", "MARKETING"]),
});

/** @param c A request. @param names The events it names. @throws {StoreError} If the store lacks one. */
function assertKnown(c: Request, names: readonly string[] = []): void {
  const { schemas } = c.var.features.eventNames;
  const unknown = names.filter((name) => !Object.hasOwn(schemas, name));
  if (unknown.length > 0) throw invalid(`The store has no event named ${unknown.join(", ")}`);
}

/** @param app Where the owners send the events of the store to their own tools. */
export function webhookAdminRoutes(app: App): void {
  app.get("/webhooks", async (c) => {
    const { webhookEndpoints, eventNames } = c.var.features;
    return c.json({
      endpoints: await webhookEndpoints.list(),
      event_names: {
        OPERATIONS: [...eventNames.operations],
        MARKETING: Object.keys(eventNames.schemas),
      },
    });
  });
  app.post("/webhooks", async (c) => {
    const endpoint = await readBody(c, endpointSchema);
    assertKnown(c, endpoint.event_types);
    const { webhookEndpoints } = c.var.features;
    return c.json(await webhookEndpoints.create(endpoint, c.var.operator.id), 201);
  });
  app.post("/webhooks/:id", async (c) => {
    const schema = endpointSchema.partial().extend({ is_active: z.boolean().optional() });
    const changes = await readBody(c, schema);
    assertKnown(c, changes.event_types);
    await c.var.features.webhookEndpoints.change(idOf(c), changes, c.var.operator.id);
    return c.body(null, 204);
  });
  app.delete("/webhooks/:id", async (c) => {
    await c.var.features.webhookEndpoints.remove(idOf(c));
    return c.body(null, 204);
  });
  app.post("/webhooks/:id/secret", async (c) => {
    const { webhookEndpoints } = c.var.features;
    return c.json({ secret: await webhookEndpoints.rotateSecret(idOf(c), c.var.operator.id) });
  });
  app.post("/webhooks/:id/try", async (c) =>
    c.json(await c.var.features.webhookEndpoints.sendTest(idOf(c))),
  );
  app.get("/webhooks/:id/deliveries", async (c) =>
    c.json({ deliveries: await c.var.features.deliveries.list(idOf(c)) }),
  );
  app.post("/deliveries/:id/resend", async (c) => {
    await c.var.features.deliveries.resend(idOf(c));
    return c.body(null, 204);
  });
}
