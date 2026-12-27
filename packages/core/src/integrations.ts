import type {
  AdapterContext,
  ContactResolver,
  EventSink,
  IntegrationAdapters,
  MarketingGateway,
  SetupReport,
  StoreConfig,
  TransactionalMailer,
} from "@modulerjs/config";
import { chooseAdapter } from "./lib/adapters";

const NONE = "none";

/**
 * Build the service that sends the store's transactional emails.
 *
 * @param context The store config and its secrets.
 * @param adapters What the store installs.
 * @returns The mailer, or null when the store sends no email.
 * @throws {Error} If `email.adapterKey` names nothing that is installed.
 */
export function createMailer(
  context: AdapterContext,
  adapters: IntegrationAdapters = {},
): TransactionalMailer | null {
  const { adapterKey } = context.config.email;
  if (adapterKey === NONE) return null;
  return chooseAdapter("email.adapterKey", adapterKey, adapters.email ?? {})(context);
}

/**
 * Build the store's marketing tool.
 *
 * @param context The store config and its secrets.
 * @param adapters What the store installs.
 * @returns The tool, or null when the store has none.
 * @throws {Error} If `marketing.adapterKey` names nothing that is installed.
 */
export function createMarketing(
  context: AdapterContext,
  adapters: IntegrationAdapters = {},
): MarketingGateway | null {
  const { adapterKey } = context.config.marketing;
  if (adapterKey === NONE) return null;
  return chooseAdapter("marketing.adapterKey", adapterKey, adapters.marketing ?? {})(context);
}

/**
 * Build the analytics and advertising tools that receive the store's events on the server.
 *
 * @param context The store config and its secrets, and who the events are about.
 * @param adapters What the store installs.
 * @returns The sinks, by name.
 * @throws {Error} If `analytics.adapterKeys` names one that is not installed.
 */
export function createEventSinks(
  context: AdapterContext & { contacts: ContactResolver },
  adapters: IntegrationAdapters = {},
): Record<string, EventSink> {
  return Object.fromEntries(
    context.config.integrations
      .filter(({ family, receivesEvents }) => family === "analytics" && receivesEvents)
      .map(({ name }) => [
        name,
        chooseAdapter("analytics.adapterKeys", name, adapters.analytics ?? {})(context),
      ]),
  );
}

/**
 * Prepare the marketing tool of the store, for example create its campaigns. It can run again
 * after an upgrade.
 *
 * @param config The store config.
 * @param adapters What the store installs.
 * @param env Where secrets are read.
 * @returns What was created, and what the operator has to start.
 * @throws If the tool refuses a request.
 */
export async function setupMarketing(
  config: StoreConfig,
  adapters: IntegrationAdapters = {},
  env: AdapterContext["env"] = process.env,
): Promise<SetupReport> {
  const report = await createMarketing({ config, env }, adapters)?.setup?.();
  return report ?? { created: [], toStart: [] };
}
