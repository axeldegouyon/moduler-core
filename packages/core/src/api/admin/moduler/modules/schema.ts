import { MODULE_FAMILIES } from "@modulerjs/config";
import { z } from "zod";

/** Which module a request is about. */
export const moduleSchema = z.object({
  family: z.enum(MODULE_FAMILIES),
  name: z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/),
});
