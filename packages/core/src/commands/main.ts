import { join } from "node:path";
import { ADMIN_FOLDER } from "@moduler/contracts";
import { ZodError } from "zod";
import { Core, type CoreOptions } from "../core.js";
import { loadModules } from "../modules/index.js";
import { StoreError } from "../platform/errors.js";
import type { StoreAnswers } from "../settings/index.js";
import { loadThemes } from "../themes/index.js";
import { openStore } from "./open.js";
import { askForOwner } from "./owner.js";
import { runCommand } from "./run.js";

type Env = Readonly<Record<string, string | undefined>>;
type Say = (line: string) => void;

/** What a new store starts with, as `./moduler setup --store` writes it in `local/.env`. */
const SETTINGS = {
  "identity.name": "MODULER_STORE_NAME",
  "identity.supportEmail": "MODULER_SUPPORT_EMAIL",
  "identity.legalEntity.name": "MODULER_COMPANY_NAME",
  "identity.legalEntity.address": "MODULER_COMPANY_ADDRESS",
  "identity.legalEntity.country": "MODULER_COMPANY_COUNTRY",
} as const;

export interface ProgramOptions extends Pick<CoreOptions, "onError"> {
  /** The root of the store, where `local/` is. */
  root: string;
}

/**
 * Run the program of a store.
 *
 * - `serve` answers the requests and does the jobs, until it is told to stop.
 * - `prepare` creates the tables and what a new store starts with; it runs at every deployment, and
 *   changes neither a product nor a setting that exists.
 * - `setup` does the same, then asks who opens the admin.
 * - `operator` creates the owner of `OPERATOR_EMAIL` and `OPERATOR_PASSWORD`.
 * - `command` does what `STORE_COMMAND` asks for, as JSON: everyone on a server can read the
 *   arguments of a program.
 *
 * @param name What to do.
 * @param options Where the store is.
 * @throws If something unexpected happens. A refusal of the store is only told to the operator.
 */
export async function main(name: string | undefined, options: ProgramOptions): Promise<void> {
  const { root, onError } = options;
  const { env } = process;
  const say: Say = (line) => process.stdout.write(`${line}\n`);
  const made = { modules: loadModules(root), themes: loadThemes(root), onError };
  if (name === "serve") {
    return serve(await Core.open({ ...made, adminFolder: join(root, ADMIN_FOLDER) }));
  }
  const work = programOf(name, env, say);
  if (!work) throw new Error(`Give serve, prepare, setup, operator or command, not "${name}"`);
  const core = await Core.open(made);
  try {
    await work(core);
  } catch (error) {
    if (!(error instanceof StoreError || error instanceof ZodError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  } finally {
    await core.close();
  }
}

/** @param name What to do. @param env The variables. @param say Shows a line. @returns What does it. */
function programOf(
  name: string | undefined,
  env: Env,
  say: Say,
): ((core: Core) => Promise<void>) | undefined {
  const createOwner = async (core: Core, email = "", password = "") => {
    const isNew = await core.features.operators.createOwner({ email, password });
    say(isNew ? `${email} can open the admin` : `${email} has an account already`);
  };
  return {
    prepare: async (core: Core) => {
      await openStore(core, answersOf(env));
      say("The store is ready");
    },
    setup: async (core: Core) => {
      await openStore(core, answersOf(env));
      const { MODULER_OPERATOR_EMAIL: email, MODULER_OPERATOR_PASSWORD: password } = env;
      // They also create another owner, for a developer who can no longer sign in.
      await (email || password ? createOwner(core, email, password) : askForOwner(core, say));
    },
    operator: (core: Core) => createOwner(core, env.OPERATOR_EMAIL, env.OPERATOR_PASSWORD),
    command: (core: Core) => runCommand(core, JSON.parse(env.STORE_COMMAND ?? "{}"), say),
  }[name ?? ""];
}

/** @param env The variables. @returns What the operator said when they created the store. */
function answersOf(env: Env): StoreAnswers {
  const settings = Object.fromEntries(
    Object.entries(SETTINGS).flatMap(([key, name]) => (env[name] ? [[key, env[name]]] : [])),
  );
  const defaultLocale = env.MODULER_LANGUAGE;
  return { settings, ...(defaultLocale && { setup: { defaultLocale } }) };
}

/** @param core The store. It works until the process is told to stop. */
async function serve(core: Core): Promise<void> {
  const { environment, platform } = core;
  const { mode, port } = environment;
  if (mode !== "server") await core.work();
  // A process that only does the jobs answers too, so that its health can be checked.
  await core.listen(port);
  platform.logger.info(`The store answers on the port ${port}`);
  const stop = () => {
    void core.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
