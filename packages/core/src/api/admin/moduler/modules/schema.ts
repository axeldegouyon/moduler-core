import { MODULE_FAMILIES } from "@moduler/config";
import { z } from "@medusajs/framework/zod";

/** Which module a request is about. */
export const moduleSchema = z.object({
  family: z.enum(MODULE_FAMILIES),
  name: z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/),
});
