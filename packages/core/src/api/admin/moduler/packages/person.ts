import type { MedusaRequest } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";

/**
 * Refuse the key of a program: new code runs in the store, so a person decides.
 *
 * @param req The request.
 * @throws {MedusaError} If nobody signed in.
 */
export function assertPerson(req: MedusaRequest): void {
  const { auth_context: auth } = req as MedusaRequest & { auth_context?: { actor_type?: string } };
  if (auth?.actor_type === "user") return;
  throw new MedusaError(MedusaError.Types.FORBIDDEN, "Sign in to the admin to do this");
}
