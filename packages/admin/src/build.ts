import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN_FOLDER, MODULES_FOLDER } from "@moduler/contracts";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, createServer, type InlineConfig, type Plugin } from "vite";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const NAME = "virtual:moduler-modules";
/** Rollup keeps other plugins away from a name that starts like this. */
const RESOLVED = `\0${NAME}`;
const STYLES = "/styles/index.css";
const ENTRIES = ["admin.ts", "admin.tsx"];
/** Where the core answers while someone works on the admin. */
const CORE = process.env.CORE_URL ?? "http://localhost:9000";

/** @param root The root of a store. @returns The modules that add something to the admin. */
export function adminEntries(root: string): { folder: string; file: string }[] {
  const modules = join(root, MODULES_FOLDER);
  if (!existsSync(modules)) return [];
  return readdirSync(modules)
    .sort()
    .flatMap((folder) => {
      const name = ENTRIES.find((entry) => existsSync(join(modules, folder, "src", entry)));
      return name ? [{ folder, file: join(modules, folder, "src", name) }] : [];
    });
}

/** @param root The root of a store. @returns What brings its modules in the admin. */
function storeModules(root: string): Plugin {
  const quote = JSON.stringify;
  return {
    name: "moduler-modules",
    enforce: "pre",
    resolveId: (id) => (id === NAME ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      const entries = adminEntries(root);
      return [
        ...entries.map(({ file }, index) => `import entry${index} from ${quote(file)};`),
        `export default [`,
        ...entries.map(
          ({ folder }, index) => `{ folder: ${quote(folder)}, entry: entry${index} },`,
        ),
        `];`,
      ].join("\n");
    },
    // The styles are made from the classes that the pages use, also those of the modules.
    transform: (code, id) =>
      id.endsWith(STYLES) ? `${code}\n@source ${quote(join(root, MODULES_FOLDER))};\n` : null,
  };
}

/** @param root The root of a store. @returns How Vite builds its admin. */
export function adminConfig(root: string): InlineConfig {
  return {
    configFile: false,
    root: PACKAGE,
    base: "/app/",
    plugins: [storeModules(root), react(), tailwindcss()],
    // The pages of the core and those of the modules share the same session and the same texts.
    resolve: { dedupe: ["react", "react-dom", "react-router", "@moduler/admin"] },
    // Prepared apart for development, the admin of the modules would be another copy, without the
    // session of the pages of the core.
    optimizeDeps: { exclude: ["@moduler/admin", "@moduler/sdk"] },
    build: { outDir: join(root, ADMIN_FOLDER), emptyOutDir: true },
  };
}

/**
 * Build the admin of a store with its modules, where the core serves it.
 *
 * @param root The root of the store.
 * @throws {Error} If a page cannot be built.
 */
export async function buildAdmin(root: string): Promise<void> {
  await build({ ...adminConfig(root), logLevel: "warn" });
}

/** @param root The root of a store. Serves its admin, which follows the changes of the files. */
async function serveAdmin(root: string): Promise<void> {
  const server = await createServer({
    ...adminConfig(root),
    server: {
      port: 5174,
      fs: { allow: [root, PACKAGE] },
      proxy: Object.fromEntries(
        ["/admin", "/auth", "/static"].map((path) => [
          path,
          // The core only answers the pages that it serves itself.
          { target: CORE, headers: { origin: new URL(CORE).origin } },
        ]),
      ),
    },
  });
  await server.listen();
  server.printUrls();
}

/** @param from A folder of a store. @returns The root of the store. */
function rootFrom(from: string): string {
  if (existsSync(join(from, MODULES_FOLDER))) return from;
  if (dirname(from) === from) throw new Error(`No ${MODULES_FOLDER} folder here or above`);
  return rootFrom(dirname(from));
}

/** @param command `build`, or `dev` to work on the pages. @throws {Error} If it is another one. */
export async function runAdminCommand(command: string | undefined): Promise<void> {
  const root = rootFrom(resolve(process.env.STORE_ROOT ?? process.cwd()));
  if (command === "build") return buildAdmin(root);
  if (command === "dev") return serveAdmin(root);
  throw new Error("Use: moduler-admin build, or moduler-admin dev");
}
