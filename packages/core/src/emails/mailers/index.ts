import type { InstalledModule, ModuleContext, TransactionalMailer } from "@moduler/contracts";
import { direct, DirectMailer } from "./direct.js";
import { sandbox, SandboxMailer } from "./sandbox.js";
import { smtp, SmtpMailer } from "./smtp.js";

/** The ways to send an email that every store has. One is used at a time. */
export const MAILERS = [
  module(smtp, (context) => new SmtpMailer(context as never)),
  module(direct, (context) => new DirectMailer(context as never)),
  module(sandbox, (context) => new SandboxMailer(context as never)),
];

/** @param definition What it asks for. @param create Builds it. @returns The way, as a module. */
function module(
  definition: object,
  create: (context: ModuleContext) => TransactionalMailer,
): InstalledModule {
  return { definition, create } as unknown as InstalledModule;
}
