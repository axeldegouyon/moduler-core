import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { CdnError } from "@moduler/config";
import { z } from "@medusajs/framework/zod";
import { parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";

const addresses = z.array(z.string().startsWith("/").max(2000)).max(20_000);
const schema = z.strictObject({
  pages: z.union([z.literal("all"), z.strictObject({ paths: addresses, prefixes: addresses })]),
});

/**
 * Make the CDN of the store forget pages. The storefront asks for it once it has built them again;
 * the keys of the CDN stay here.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { pages } = parseInput(schema, req.body);
  const { cdn } = await getRuntime(req.scope);
  try {
    await cdn.purge(pages);
    res.sendStatus(204);
  } catch (error) {
    if (!(error instanceof CdnError)) throw error;
    // The storefront tries again later when it is only a matter of time.
    res.status(error.isTemporary ? 503 : 422).json({ type: "cdn", message: error.message });
  }
}
