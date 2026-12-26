import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { getRuntime } from "../../../../runtime";

/** List the emails that the store sends. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { emailDesk } = await getRuntime(req.scope);
  res.json({ emails: await emailDesk.list() });
}
