import type { Core } from "../core.js";
import type { StoreAnswers } from "../settings/index.js";

/**
 * Give a store what it needs to sell, after its first start and after each update. What an
 * operator changed stays.
 *
 * @param core The store.
 * @param answers What its operator said when they created it.
 */
export async function openStore(core: Core, answers: StoreAnswers = {}): Promise<void> {
  const { settings, logger } = core.platform;
  const modules = answers.modules?.map((module) => core.features.modules.firstRow(module));
  await settings.open({ setup: answers.setup, ...(modules && { modules }) });
  await core.features.packageScripts.install();
  await core.features.modules.ensureKind();
  const { refused } = await settings.fill(core.features.base, answers.settings);
  if (refused.length > 0) {
    const names = refused.join(", ");
    logger.warn(`These settings are no longer accepted, so their default is used: ${names}`);
  }
  await core.features.prepare();
}
