import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { isPath } from "@moduler/config";
import { localeOf } from "../../../../../../lib/http";
import type { PathKind } from "../../../../../../modules/redirects/service";
import { getRuntime } from "../../../../../../runtime";

const KINDS: Readonly<Record<string, PathKind>> = {
  products: "PRODUCT",
  categories: "CATEGORY",
  pages: "PAGE",
};

/**
 * Tell what an address leads to, or led to: the id of the record, and the language in which the
 * address is its own. Nothing is found for a draft: its address may say what the store prepares.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const kind = KINDS[req.params.kind!];
  if (!kind) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Unknown kind of address");
  const { addresses, config } = await getRuntime(req.scope);
  const { path = "" } = req.params;
  const locale = localeOf(req) ?? config.defaultLocale;
  res.json({ found: isPath(path) ? await addresses.locate(kind, path, locale) : null });
}
