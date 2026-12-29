import { z } from "zod";
import { type App, readQuery } from "../http.js";
import { search } from "./search.js";

/** @param app Where the operators search everywhere at once. */
export function searchAdminRoutes(app: App): void {
  app.get("/search", async (c) => {
    const { q } = readQuery(c, z.object({ q: z.string().trim().min(2).max(100) }));
    return c.json({ results: await search(c.var.features.db, q) });
  });
}
