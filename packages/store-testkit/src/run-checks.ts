import { join } from "node:path";
import { CommandFailed, commandOf, run } from "./run.js";

/**
 * Test an open store in a browser, and show the results in the terminal.
 *
 * @param url The address of the store.
 * @param results Where the traces of what fails are written; a temporary folder by default.
 * @returns Whether every test passes.
 */
export async function runChecks(url: string, results?: string): Promise<boolean> {
  const here = import.meta.dirname;
  const playwright = commandOf(here, "@playwright/test", "playwright");
  const env = {
    ...process.env,
    STORE_URL: url,
    ...(results && { TEST_RESULTS: results }),
    // Without this, the installation deletes the browsers of other projects.
    PLAYWRIGHT_SKIP_BROWSER_GC: "1",
  };
  const options = { env, stdio: "inherit" as const };
  // Quick when the browser is there already.
  await run([playwright, "install", "chromium"], options);
  try {
    await run([playwright, "test", "--config", join(here, "playwright.config.js")], options);
    return true;
  } catch (error) {
    if (error instanceof CommandFailed) return false;
    throw error;
  }
}
