import { z } from "zod";
import { type App, idOf, idText, pageQuery, readBody, readQuery } from "../http.js";

/** @param app Where the operators follow the payments that customers contest. */
export function disputeAdminRoutes(app: App): void {
  app.get("/disputes", async (c) => {
    const schema = pageQuery.extend({
      order_id: idText.optional(),
      open: z.stringbool().default(false),
    });
    return c.json(await c.var.features.disputes.list(readQuery(c, schema)));
  });
  app.post("/disputes/:id", async (c) => {
    const { status } = await readBody(c, z.strictObject({ status: z.enum(["WON", "LOST"]) }));
    await c.var.features.disputes.close(idOf(c), status, c.var.operator.id);
    return c.body(null, 204);
  });
}
