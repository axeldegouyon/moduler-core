import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";
import { idText, parseInput } from "../../../../../lib/http";
import { getRuntime } from "../../../../../runtime";

const MAX_IDS = 100;
const schema = z.object({
  /** Separated by commas. */
  ids: z
    .string()
    .transform((text) => text.split(","))
    .pipe(z.array(idText).max(MAX_IDS)),
});

/** Give where some products are, in each language of the store. A draft is not there. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { ids } = parseInput(schema, { ids: req.query.ids });
  const { addresses } = await getRuntime(req.scope);
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "handle"],
    filters: { id: ids, status: "published" },
  });
  res.json({ paths: await addresses.pathsOf("PRODUCT", data) });
}
