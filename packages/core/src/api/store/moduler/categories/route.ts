import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { seoOf } from "../../../../services/addresses/seo";
import { getRuntime } from "../../../../runtime";

/** Give where the categories are, in each language of the store, and what search engines show. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { addresses, catalogTexts } = await getRuntime(req.scope);
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_category",
    fields: ["id", "handle"],
    filters: { is_active: true, is_internal: false },
  });
  const ids = data.map(({ id }) => id);
  const [paths, texts] = await Promise.all([
    addresses.pathsOf("CATEGORY", data),
    catalogTexts.read("CATEGORY", ids),
  ]);
  res.json({
    categories: Object.fromEntries(
      ids.map((id) => [id, { paths: paths[id], seo: seoOf(texts[id]) }]),
    ),
  });
}
