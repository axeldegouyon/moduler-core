#!/usr/bin/env node
import { statSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CommandError } from "./env-file.js";
import { Installer } from "./installer.js";
import { alone } from "./lock.js";
import { isPackageName, Packages } from "./packages.js";
import { EnvironmentPrompter, type Prompter, TerminalPrompter } from "./prompter.js";
import { ProcessRunner } from "./runner.js";
import { setup } from "./setup.js";
import { readKeys } from "./signature.js";
import { Store } from "./store.js";

const USAGE = `Usage, from the folder of the store:
  moduler setup              write .env, with random secrets
  moduler deploy             start the store, change its settings or create a new one
  moduler update [commit]    move to the last version, and come back if it does not answer
  moduler list               show the themes and the modules, with their versions
  moduler add <name>         install a theme or a module, such as module-payment-paypal
  moduler update <name>      replace a theme or a module with its last version
  moduler installer          install what the owners of the store choose in the admin, until stopped
  moduler backup             save .env and the data in .store/backups
  moduler restore <name>     put back a folder of .store/backups, or "latest" for the nightly backup

  --no-questions             take the answers from environment variables
  --allow-unsigned           let the installer take packages that npm did not sign, from a
                             registry of your own`;

const LOOK_EVERY_MS = 2000;
const BEAT_EVERY_MS = 10_000;

/** Write `.env`, and say what was added. */
function runSetup(root: string): void {
  const { isNew, added } = setup(root);
  if (isNew) console.log("Created .env with random secrets.");
  else console.log(added.length > 0 ? `Added to .env: ${added.join(", ")}` : ".env is complete.");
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
  const notes = {
    installed: "",
    changed: "changed in this store: no update",
    missing: "its folder is missing",
    own: "of this store",
  };
  for (const { folder, version, state } of packages.list()) {
    console.log([folder.padEnd(36), version.padEnd(10), notes[state]].join(" ").trimEnd());
  }
}

/** @param install Changes a theme or a module. Say what the operator does next. */
async function installPackage(install: () => Promise<void>): Promise<void> {
  await install();
  console.log('Run "npm run deploy" to use it, or "npm install" on your own computer.');
}

/**
 * Install what the admin asks for, until the program is stopped or its own files change.
 *
 * @param root The folder of the store.
 * @param isUnsignedAllowed Whether a package may come without the signature of npm.
 */
async function runInstaller(root: string, isUnsignedAllowed: boolean): Promise<void> {
  const runner = new ProcessRunner(root);
  const packagesWith = (log: (line: string) => void) =>
    new Packages(root, runner, log, isUnsignedAllowed ? undefined : readKeys);
  const installer = new Installer(root, {
    catalog: () => packagesWith(() => undefined).catalog(),
    install: (action, name, log) => {
      const store = new Store(root, runner, new EnvironmentPrompter({}), {}, log);
      return alone(root, () => store.install(action, name, packagesWith(log)));
    },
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
  const [command, argument] = positionals;
  const root = process.cwd();
  // Without a terminal, a question would wait for ever.
  const isSilent = values["no-questions"] || !process.stdin.isTTY;
  const prompter = isSilent ? new EnvironmentPrompter(process.env) : new TerminalPrompter();
  const log = (line: string) => console.log(line);
  const store = new Store(
    root,
    new ProcessRunner(root),
    prompter,
    isSilent ? process.env : {},
    log,
  );
  if (command === "setup") return runSetup(root);
  if (command === "deploy") return alone(root, () => deploy(store, prompter));
  const packages = new Packages(root, new ProcessRunner(root), log);
  if (command === "list") return showPackages(packages);
  if (command === "add" && argument)
    return alone(root, () => installPackage(() => packages.add(argument)));
  if (command === "update" && argument && isPackageName(argument)) {
    return alone(root, () => installPackage(() => packages.update(argument)));
  }
  if (command === "update") return alone(root, () => store.update(argument));
  if (command === "installer") return runInstaller(root, values["allow-unsigned"] ?? false);
  if (command === "backup") return alone(root, () => store.backup());
  if (command === "restore" && argument) return alone(root, () => store.restore(argument));
  console.log(USAGE);
  if (!values.help) process.exitCode = 64;
}

main().catch((error: unknown) => {
  // A message is enough for what the operator can fix; the rest is a defect to report.
  console.error(error instanceof CommandError ? `\n${error.message}` : error);
  process.exitCode = 1;
});
