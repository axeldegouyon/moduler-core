#!/usr/bin/env node
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CommandError } from "./env-file.js";
import { Installer } from "./installer.js";
import { alone } from "./lock.js";
import { askModules } from "./module-question.js";
import { FIRST_THEME, isModule, isPackageName } from "./package-names.js";
import { type PackageAction, Packages } from "./packages.js";
import { EnvironmentPrompter, type Prompter, TerminalPrompter } from "./prompter.js";
import { ProcessRunner, type Runner } from "./runner.js";
import { readEnv, setup } from "./setup.js";
import { readKeys } from "./signature.js";
import { Stack } from "./stack.js";
import { Store } from "./store.js";
import { Transfer } from "./transfer.js";

const USAGE = `Usage, from the folder of the store:
  moduler setup              write .env, with random secrets, and choose the first modules
  moduler deploy             start the store, change its settings or create a new one
  moduler update [commit]    move to the last version, and come back if it does not answer
  moduler list               show the themes and the modules, with their versions
  moduler add <name> …       install themes or modules, such as module-payment-paypal
  moduler update <name> …    move them to their last version for this store
  moduler remove <name> …    remove them
  moduler import <file>      add the products, pages and customers of a .json file, or update them
  moduler export <file>      write those of the store to a .json file, with the pictures next to it
  moduler installer          do what the owners of the store choose in the admin, until stopped
  moduler backup             save .env and the data in .store/backups
  moduler restore <name>     put back a folder of .store/backups, or "latest" for the nightly backup

  --no-questions             take the answers from environment variables
  --allow-unsigned           let the installer take packages that npm did not sign, from a
                             registry of your own`;

/** The commands that change the themes and the modules. */
const CHANGES: Readonly<Record<string, PackageAction>> = {
  add: "install",
  update: "update",
  remove: "remove",
};
const LOOK_EVERY_MS = 2000;
const BEAT_EVERY_MS = 10_000;

/** What a command works with. */
interface Context {
  root: string;
  runner: Runner;
  prompter: Prompter;
  packages: Packages;
  store: Store;
  log: (line: string) => void;
}

/** @param root The folder of the store. @returns Whether its applications are installed here. */
const isDevelopment = (root: string) => existsSync(join(root, "node_modules/backend"));

/** Write `.env`, and give a new store its first theme. A developer also chooses its modules. */
async function runSetup({ root, prompter, packages, runner, log }: Context): Promise<void> {
  const { isNew, added } = setup(root);
  if (isNew) log("Created .env with random secrets.");
  else log(added.length > 0 ? `Added to .env: ${added.join(", ")}` : ".env is complete.");
  // The images that GitHub builds need a theme too.
  const theme = packages.hasTheme() ? [] : [FIRST_THEME];
  const isEmpty = packages.list().every(({ folder }) => !isModule(folder));
  // On a server, "moduler deploy" asks.
  const isAsked = isDevelopment(root) && isEmpty;
  const modules = isAsked ? await askModules(prompter, packages, log, true) : [];
  const names = [...theme, ...modules];
  if (names.length === 0) return;
  await packages.change("install", names);
  if (isDevelopment(root)) await installDependencies(runner);
}

/** Give the applications what the themes and the modules need. */
async function installDependencies(runner: Runner): Promise<void> {
  await runner.run(["npm", "install", "--no-audit", "--no-fund"]);
}

/** Ask which of the three deployments the operator wants, then run it. */
async function deploy(store: Store, prompter: Prompter): Promise<void> {
  const action = await prompter.choice({
    name: "MODULER_ACTION",
    label: "What do you want to do?",
    options: {
      deploy: "Deploy with the existing .env",
      configure: "Change the configuration, and keep the data",
      create: "Create a new store",
    },
    current: "deploy",
  });
  if (action === "create") return store.create();
  return action === "configure" ? store.configure() : store.deploy();
}

/** Show the themes and the modules of the store. */
function showPackages(packages: Packages): void {
  const list = packages.list();
  if (list.length === 0) console.log("Nothing is installed: npm run add module-…");
  for (const { folder, version, state } of list) {
    // A copy of a theme of npm keeps its `.gitignore`, and Git would lose the work.
    const isLost = state === "own" && packages.isIgnored(folder);
    const own = isLost
      ? "of this store, but Git ignores it: delete its .gitignore"
      : "of this store";
    const note = state === "own" ? own : "";
    console.log([folder.padEnd(36), version.padEnd(10), note].join(" ").trimEnd());
  }
}

/**
 * Install, update or remove themes and modules: in the folders of a developer, or in the store that
 * runs on this server.
 *
 * @param action What to do.
 * @param names The packages.
 * @param context The store.
 */
async function changePackages(
  action: PackageAction,
  names: readonly string[],
  { root, packages, runner, store, log }: Context,
): Promise<void> {
  if (isDevelopment(root)) {
    if (!(await packages.change(action, names))) return;
    await installDependencies(runner);
    return log('Start "npm run dev" again to use it.');
  }
  if (await store.isDeployed()) return store.change(action, names);
  if (await packages.change(action, names)) log('Run "npm run deploy" to use it.');
}

/**
 * Move products, pages and customers between the store and a file.
 *
 * @param action Which way.
 * @param file The file.
 * @param context The store.
 * @throws {CommandError} If there is no store here, or it cannot be done.
 */
async function transfer(
  action: "import" | "export",
  file: string,
  { root, runner, store, log }: Context,
): Promise<void> {
  const isHere = isDevelopment(root);
  if (!isHere && !(await store.isDeployed())) {
    throw new CommandError("There is no store here yet: npm run deploy.");
  }
  const containers = isHere ? null : new Stack(readEnv(root)!, runner);
  await new Transfer(root, runner, containers, log)[action](file);
}

/**
 * Do what the admin asks for, until the program is stopped or its own files change.
 *
 * @param root The folder of the store.
 * @param isUnsignedAllowed Whether a package may come without the signature of npm.
 */
async function runInstaller(root: string, isUnsignedAllowed: boolean): Promise<void> {
  const runner = new ProcessRunner(root);
  const packagesWith = (log: (line: string) => void) =>
    new Packages(root, runner, log, isUnsignedAllowed ? undefined : readKeys);
  const silent = packagesWith(() => undefined);
  const installer = new Installer(root, {
    search: () => silent.search(),
    catalog: (known) => silent.catalog(known),
    change: ({ action, names, isAutomatic }, log) => {
      const store = new Store(root, runner, new EnvironmentPrompter({}), {}, log);
      const options = { packages: packagesWith(log), isLenient: isAutomatic };
      return alone(root, () => store.change(action, names, options));
    },
    nightAt: () => hourAfter(readEnv(root)?.get("BACKUP_AT") || "02:30"),
  });
  const own = fileURLToPath(import.meta.url);
  const versionOf = () => statSync(own, { throwIfNoEntry: false })?.mtimeMs;
  const version = versionOf();
  installer.beat();
  const heart = setInterval(() => installer.beat(), BEAT_EVERY_MS);
  console.log("The installer waits for the admin.");
  // An update of the store brings its own version of this program: systemd starts it again.
  while (versionOf() === version) {
    await installer.work();
    await sleep(LOOK_EVERY_MS);
  }
  clearInterval(heart);
}

/** @param time A time such as `02:30`, at which the backup starts. @returns An hour later. */
function hourAfter(time: string): string {
  const [hours, minutes] = time.split(":");
  return `${(Number(hours) + 1) % 24}:${minutes}`;
}

/** Run the command of the arguments. */
async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "no-questions": { type: "boolean" },
      "allow-unsigned": { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  const [command, ...names] = positionals;
  const [argument] = names;
  const root = process.cwd();
  // Without a terminal, a question would wait for ever.
  const isSilent = values["no-questions"] || !process.stdin.isTTY;
  const prompter = isSilent ? new EnvironmentPrompter(process.env) : new TerminalPrompter();
  const log = (line: string) => console.log(line);
  const runner = new ProcessRunner(root);
  const store = new Store(root, runner, prompter, isSilent ? process.env : {}, log);
  const packages = new Packages(root, runner, log);
  const context = { root, runner, prompter, packages, store, log };
  if (command === "setup") return alone(root, () => runSetup(context));
  if (command === "deploy") return alone(root, () => deploy(store, prompter));
  if (command === "list") return showPackages(packages);
  const isChange = command === "update" ? names.some(isPackageName) : names.length > 0;
  if (command && Object.hasOwn(CHANGES, command) && isChange) {
    return alone(root, () => changePackages(CHANGES[command]!, names, context));
  }
  if (command === "update") return alone(root, () => store.update(argument));
  if (command === "installer") return runInstaller(root, values["allow-unsigned"] ?? false);
  if ((command === "import" || command === "export") && argument) {
    return alone(root, () => transfer(command, argument, context));
  }
  if (command === "backup") return alone(root, () => store.backup());
  if (command === "restore" && argument) return alone(root, () => store.restore(argument));
  console.log(USAGE);
  if (!values.help) process.exitCode = 64;
}

main().catch((error: unknown) => {
  // A message is enough for what the operator can fix; the rest is a defect to report.
  const isExpected =
    error instanceof CommandError ||
    String((error as { code?: string }).code).startsWith("ERR_PARSE_ARGS");
  const [message] = String((error as Error).message).split(". To specify a positional");
  console.error(isExpected ? `\n${message}` : error);
  process.exitCode = 1;
});
