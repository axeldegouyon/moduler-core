import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { publicSettings, withSettings } from "@modulerjs/config";
import { SETTINGS_MODULE } from "../../../../modules/settings";
import type SettingsModuleService from "../../../../modules/settings/service";
import { getRuntime } from "../../../../runtime";

/**
 * Give what the storefront shows: the languages, the regions, the public part of the modules, and
 * the settings. It keeps them until one of them changes.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  await req.scope.resolve<SettingsModuleService>(SETTINGS_MODULE).latest();
  const { base, config } = await getRuntime(req.scope);
  res.json(withSettings(base, publicSettings(config)));
}
