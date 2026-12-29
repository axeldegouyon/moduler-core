import type { App } from "../http.js";

/** @param app Where the operators read what the store told them. */
export function alertAdminRoutes(app: App): void {
  app.get("/notices", async (c) => c.json({ notices: await c.var.features.alerts.list() }));
}
