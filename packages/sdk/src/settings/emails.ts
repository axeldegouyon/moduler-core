import { z } from "zod";

/** The emails that the store sends. */
export const emailSettings = z.strictObject({
  /** The address they come from; the support address of the store when it is empty. */
  fromAddress: z.email().optional(),
});
