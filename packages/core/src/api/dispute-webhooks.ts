import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { getRuntime } from "../runtime";

/**
 * Take the disputes out of the webhooks of the payment providers. Medusa handles the others: a
 * provider sends them all to one address, with one signature.
 *
 * @param req The webhook.
 * @param res The response.
 * @param next Gives the webhook to Medusa.
 */
export async function receiveDisputes(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const { disputes } = await getRuntime(req.scope);
  // Medusa's name of the provider holds the name of the module twice.
  const name = String(req.params.provider).split("_")[0]!;
  if (!disputes.isAbout(name, req.body)) return next();
  const rawBody = (req as MedusaRequest & { rawBody?: Buffer }).rawBody?.toString("utf8") ?? "";
  res.sendStatus((await disputes.receive(name, rawBody, req.headers)) ? 200 : 401);
}
