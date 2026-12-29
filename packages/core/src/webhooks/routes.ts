import { EVENT_NAMES } from "@moduler/config";
import { z } from "zod";
import { type App, idOf, readBody } from "../http.js";
import { OPERATIONS } from "./endpoints.js";

const endpointSchema = z.strictObject({
  url: z.string().max(2000),
  event_types: z.array(z.enum(EVENT_NAMES)).min(1),
  purpose: z.enum(["OPERATIONS", "MARKETING"]),
});

/** @param app Where the owners send the events of the store to their own tools. */
export function webhookAdminRoutes(app: App): void {
  app.get("/webhooks", async (c) =>
    c.json({
      endpoints: await c.var.features.webhookEndpoints.list(),
      event_names: {
        OPERATIONS: EVENT_NAMES.filter((name) => OPERATIONS.test(name)),
        MARKETING: EVENT_NAMES,
      },
    }),
  );
  app.post("/webhooks", async (c) => {
    const endpoint = await readBody(c, endpointSchema);
    const { webhookEndpoints } = c.var.features;
    return c.json(await webhookEndpoints.create(endpoint, c.var.operator.id), 201);
  });
  app.post("/webhooks/:id", async (c) => {
    const schema = endpointSchema.partial().extend({ is_active: z.boolean().optional() });
    const changes = await readBody(c, schema);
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
