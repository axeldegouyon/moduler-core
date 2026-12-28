import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";
import {
  type PackagesRequest,
  packagesRequestSchema,
} from "../../../../services/modules/packages-desk";
import { noteChanges } from "../../../admin-guards";
import { assertPerson } from "./person";

/** List the themes and the modules, with their versions, and say what the server does with them. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { packagesDesk } = await getRuntime(req.scope);
  res.json(await packagesDesk.view());
}

/** Ask the server to change the themes and the modules, or to look for new versions. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const request = parseInput(packagesRequestSchema, req.body);
  noteChanges(res, describe(request));
  assertPerson(req);
  const { packagesDesk } = await getRuntime(req.scope);
  await packagesDesk.ask(request);
  res.sendStatus(202);
}

/** @param request What an owner asks for. @returns The lines of the activity log. */
function describe(request: PackagesRequest): string[] {
  if (request.action === "check") return ["check for new versions"];
  if (request.action === "automatic") return [`automatic updates: ${request.isOn ? "on" : "off"}`];
  return request.tasks.map((task) => {
    if ("archive" in task) return `install the archive ${task.archive}`;
    return `${task.action} ${task.name}${task.withData ? " with the data" : ""}`;
  });
}
