import { createHash } from "node:crypto";
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { parseInput, shortText } from "../../../../../lib/http";
import { getRuntime } from "../../../../../runtime";
import { noteChanges } from "../../../../admin-guards";
import { assertPerson } from "../person";

const schema = z.strictObject({
  name: shortText,
  /** The archive, in base64. */
  content: z.base64().max(14_000_000),
});

/** Keep the archive of a theme or a module, for the change that installs it. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { name, content } = parseInput(schema, req.body);
  const archive = Buffer.from(content, "base64");
  const hash = createHash("sha256").update(archive).digest("hex");
  // Nobody signed it: the log says which file it was.
  const about = `${name} (sha256 ${hash})`;
  noteChanges(res, [about]);
  assertPerson(req);
  const { packagesDesk } = await getRuntime(req.scope);
  const id = await packagesDesk.keepArchive(archive);
  noteChanges(res, [`${about}: ${id}`]);
  res.status(201).json({ id });
}
