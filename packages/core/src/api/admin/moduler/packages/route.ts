import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { z } from "zod";
import { parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";
import { noteChanges } from "../../../admin-guards";

const schema = z.strictObject({
  action: z.enum(["install", "update"]),
  name: z.string().max(200),
  /** What the authenticator application of the owner shows now. */
  code: z.string().trim().min(1).max(20),
});

/** List the themes and the modules, with their versions, and say what the installer does. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { installer } = await getRuntime(req.scope);
  res.json(await installer.view());
}

/** Ask the installer for a theme or a module. New code runs in the store: the owner proves again who they are. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { action, name, code } = parseInput(schema, req.body);
  noteChanges(res, [`${action} ${name}`]);
  await checkSecondFactor(req, code);
  const { installer } = await getRuntime(req.scope);
  await installer.ask({ action, name });
  res.sendStatus(202);
}

/** @throws {MedusaError} If the session is not one of a person, or the code is not right. */
async function checkSecondFactor(req: MedusaRequest, code: string): Promise<void> {
  const { auth_context: auth } = req as MedusaRequest & {
    auth_context?: { actor_type?: string; auth_identity_id?: string };
  };
  if (auth?.actor_type !== "user" || !auth.auth_identity_id) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Sign in to the admin to do this");
  }
  const accounts = req.scope.resolve(Modules.AUTH);
  const { auth_identity_id } = auth;
  const { id } = await accounts.createAuthMfaChallenge({ auth_identity_id });
  await accounts.verifyAuthMfaChallenge({ id, method: "totp", code, auth_identity_id });
}
