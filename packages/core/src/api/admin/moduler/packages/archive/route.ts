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

/** Ask the installer to install a theme or a module from an archive. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { name, content } = parseInput(schema, req.body);
  const archive = Buffer.from(content, "base64");
  const hash = createHash("sha256").update(archive).digest("hex");
  // Nobody signed it: the log says which file it was.
  noteChanges(res, [`install the archive ${name} (sha256 ${hash})`]);
  assertPerson(req);
  const { installer } = await getRuntime(req.scope);
  await installer.askArchive(archive);
  res.sendStatus(202);
}
