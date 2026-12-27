import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";
import {
  type InstallerRequest,
  installerRequestSchema,
} from "../../../../services/modules/installer";
import { noteChanges } from "../../../admin-guards";

/** List the themes and the modules, with their versions, and say what the installer does. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { installer } = await getRuntime(req.scope);
  res.json(await installer.view());
}

/** Ask the installer to change the themes and the modules, or to look for new versions. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const request = parseInput(installerRequestSchema, req.body);
  noteChanges(res, [describe(request)]);
  const { auth_context: auth } = req as MedusaRequest & { auth_context?: { actor_type?: string } };
  // New code runs in the store: a person decides, never the key of a program.
  if (auth?.actor_type !== "user") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Sign in to the admin to do this");
  }
  const { installer } = await getRuntime(req.scope);
  await installer.ask(request);
  res.sendStatus(202);
}

/** @param request What an owner asks for. @returns The line of the activity log. */
function describe(request: InstallerRequest): string {
  if ("names" in request) return `${request.action} ${request.names.join(", ")}`;
  if (request.action === "check") return "check for new versions";
  return `automatic updates: ${request.isOn ? "on" : "off"}`;
}
