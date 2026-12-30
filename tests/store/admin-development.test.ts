import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adminConfig } from "@moduler/admin/build";
import { createServer } from "vite";
import { afterEach, beforeEach, expect, it } from "vitest";

const PACKAGES = join(import.meta.dirname, "../../packages");

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moduler-admin-")));
  // Copies, as npm installs them: Vite does not prepare the linked packages of a workspace.
  for (const name of ["admin", "sdk"]) {
    for (const part of ["package.json", "dist"]) {
      cpSync(join(PACKAGES, name, part), join(root, "node_modules/@moduler", name, part), {
        recursive: true,
      });
    }
  }
  mkdirSync(join(root, "local/modules/sample/src"), { recursive: true });
  writeFileSync(join(root, "local/modules/sample/src/admin.ts"), "export default {};\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("gives to the modules the admin that the core shows, not a copy without its session", async () => {
  const server = await createServer({
    ...adminConfig(root),
    cacheDir: join(root, "cache"),
    server: { middlewareMode: true, ws: false },
    logLevel: "silent",
  });
  try {
    const { pluginContainer } = server.environments.client;
    const fileOf = async (name: string, importer: string) =>
      (await pluginContainer.resolveId(name, importer))?.id.replace(/\?.*/, "");
    const installed = join(root, "node_modules/@moduler");
    const entry = join(installed, "sdk/dist/admin.js");
    const module = join(root, "local/modules/sample/src/admin.ts");
    expect(await fileOf("@moduler/sdk/admin", module)).toBe(entry);
    // `dedupe` may find it from the package of the admin: what matters is that it is a file of it.
    expect(await fileOf("@moduler/admin", entry)).toMatch(/\/admin\/dist\/index\.js$/);
  } finally {
    await server.close();
  }
});
