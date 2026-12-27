import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";
import {
  type InstallerRequest,
  installerRequestSchema,
} from "../../../../services/modules/installer";
import { noteChanges } from "../../../admin-guards";
import { assertPerson } from "./person";

/** List the themes and the modules, with their versions, and say what the installer does. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { installer } = await getRuntime(req.scope);
  res.json(await installer.view());
}

/** Ask the installer to change the themes and the modules, or to look for new versions. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const request = parseInput(installerRequestSchema, req.body);
  noteChanges(res, [describe(request)]);
  assertPerson(req);
  const { installer } = await getRuntime(req.scope);
  await installer.ask(request);
  res.sendStatus(202);
}

/** @param request What an owner asks for. @returns The line of the activity log. */
function describe(request: InstallerRequest): string {
  if ("names" in request) {
    const data = request.withData ? " with the data" : "";
    return `${request.action} ${request.names.join(", ")}${data}`;
  }
  if (request.action === "check") return "check for new versions";
  return `automatic updates: ${request.isOn ? "on" : "off"}`;
}
