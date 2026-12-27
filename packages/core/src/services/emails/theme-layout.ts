import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { EmailLayout } from "@modulerjs/config/email";
import { themeFolder } from "@modulerjs/config/theme";

/**
 * Read the design of the emails from the theme that the store config names.
 *
 * @param root The root of the store.
 * @param theme The name of the theme.
 * @returns What `email/index.ts` of the theme exports by default.
 * @throws {Error} If the theme does not exist, or has no design for the emails.
 */
export function themeEmailLayout(root: string, theme: string): EmailLayout {
  const file = join(themeFolder(root, theme), "email", "index.ts");
  const layout = existsSync(file) && (createRequire(file)(file) as { default?: unknown }).default;
  if (typeof layout !== "function") {
    throw new Error(`The theme "${theme}" needs email/index.ts, with an EmailLayout by default`);
  }
  return layout as EmailLayout;
}
