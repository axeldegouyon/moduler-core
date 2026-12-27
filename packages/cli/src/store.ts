import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CommandError, EnvFile } from "./env-file.js";
import { installerFolders } from "./installer.js";
import { askModules } from "./module-question.js";
import { FIRST_THEME, folderOf, fullName, isModule } from "./package-names.js";
import { type PackageAction, Packages } from "./packages.js";
import type { Prompter } from "./prompter.js";
import { databaseProblem, type FirstAnswers, Questions } from "./questions.js";
import type { Runner } from "./runner.js";
import { newEnv, readEnv, setup } from "./setup.js";
import { Stack } from "./stack.js";

/** What a new store takes from the one before it: how it lives on this server. */
const SERVER_SETTINGS = [
  "COMPOSE_PROJECT_NAME",
  "IMAGE_PREFIX",
  "HTTP_PORT",
  "HTTPS_PORT",
  "STATUS_PORT",
  "LOG_DRIVER",
  "BUILD_NETWORK",
];
/** The backups that commands make by themselves, and how many of each stay on the server. */
const AUTOMATIC = ["-update", "-modules", "-configure"];
const KEPT = 3;
/** The folder of a backup that holds the themes and the modules. */
const CODE = "code";
/** What the operator types for the last nightly backup. */
const LATEST = "latest";
const PASSWORD_LENGTH = 12;
const COMMIT = /^[0-9a-f]{40}$/;

/** What the operator does with a store on a server. */
export class Store {
  /**
   * @param root The folder of the store.
   * @param runner Runs Docker, Git and npm.
   * @param prompter Answers the questions.
   * @param variables The environment, whose variables of `.env.example` replace those of `.env`.
   * @param log Tells the operator what happens.
   */
  constructor(
    private readonly root: string,
    private readonly runner: Runner,
    private readonly prompter: Prompter,
    private readonly variables: Readonly<Record<string, string | undefined>>,
    private readonly log: (line: string) => void,
  ) {}

  /**
   * Start the store with the `.env` it has. The database is kept, or created; an empty one can
   * receive a backup, or its first settings and operator.
   *
   * @throws {CommandError} If there is no `.env`, or a step fails.
   */
  async deploy(): Promise<void> {
    if (!existsSync(join(this.root, ".env"))) {
      throw new CommandError('There is no .env yet: choose "Create a new store".');
    }
    setup(this.root);
    const env = this.#env();
    this.#takeVariables(env);
    const stack = this.#stack(env);
    await this.#installFirst([], stack);
    await this.#prepare(env);
    const { products, operators } = await stack.state();
    const isEmpty = products === 0 && operators === 0;
    if (isEmpty && (await this.#restoreInstead(env))) return;
    if (isEmpty) {
      const answers = await new Questions(env, this.prompter).identity();
      const modules = await this.#askModules(stack);
      const { email, password } = await this.#askOperator();
      if (await this.#installFirst(modules, stack)) await this.#prepare(env);
      await this.#start(stack, answers);
      await stack.createOperator(email, password);
    } else await this.#start(stack);
    await this.#openPages(stack);
    this.#tellAddresses(env);
  }

  /**
   * Change what `.env` says and keep the data. The store itself and its modules are in its admin.
   *
   * @throws {CommandError} If there is no `.env`, or the store refuses a setting.
   */
  async configure(): Promise<void> {
    const env = this.#env();
    this.#takeVariables(env);
    const questions = new Questions(env, this.prompter);
    const sections: Record<string, [label: string, ask: () => Promise<void>]> = {
      apply: ["Nothing more: apply the changes", async () => undefined],
      addresses: ["Domains", () => questions.addresses()],
      tools: ["Tools next to the store, backups", () => questions.tools()],
      cdn: ["CDN, in front of the store", () => questions.cdn()],
      other: ["Another variable", () => questions.other()],
    };
    const options = Object.fromEntries(
      Object.entries(sections).map(([key, [label]]) => [key, label]),
    );
    for (let section = ""; this.prompter.isInteractive && section !== "apply";) {
      section = await this.prompter.choice({
        name: "MODULER_SECTION",
        label: "What do you want to change?",
        options,
        current: "apply",
      });
      await sections[section]![1]();
    }
    await this.#saveCopy("configure");
    await this.#prepare(env);
    const stack = this.#stack(env);
    await this.#start(stack);
    await this.#openPages(stack);
    this.#tellAddresses(env);
  }

  /**
   * Open a new store. One that exists on this server is saved, then replaced, only once the
   * operator typed its address.
   *
   * @throws {CommandError} If the address is not the right one, or a step fails.
   */
  async create(): Promise<void> {
    const old = readEnv(this.root);
    const env = newEnv(this.root);
    for (const name of SERVER_SETTINGS) {
      const value = old?.get(name);
      if (value) env.set(name, value);
    }
    this.#takeVariables(env);
    const hasData = await this.#stack(old ?? env).hasData();
    if (hasData && !old) {
      throw new CommandError(
        "This server keeps the data of a store, but its .env is missing. Put it back, or choose another COMPOSE_PROJECT_NAME.",
      );
    }

    const questions = new Questions(env, this.prompter);
    const answers = await questions.identity();
    await questions.addresses();
    await questions.database();
    await questions.tools();
    const database = env.get("DATABASE_URL");
    if (hasData && database && database === old?.get("DATABASE_URL")) {
      throw new CommandError("This database holds the store to replace: give an empty one.");
    }
    const modules = await this.#askModules(this.#stack(env));
    const operator = await this.#askOperator();

    if (old) await this.#saveCopy("replace", hasData ? this.#stack(old) : undefined);
    if (old && hasData) await this.#confirmReplacement(old);
    // Before anything is deleted: npm may not answer.
    await this.#installFirst(modules, this.#stack(env));
    if (old && hasData) {
      this.log("Deleting the data of the store before this one");
      await this.#stack(old).wipe();
    }
    await this.#prepare(env);
    const stack = this.#stack(env);
    const { products, operators } = await stack.state();
    if (products + operators > 0) {
      throw new CommandError("The database at this address holds a store: give an empty one.");
    }
    await this.#start(stack, answers);
    await stack.createOperator(operator.email, operator.password);
    await this.#openPages(stack);
    this.#tellAddresses(env);
  }

  /**
   * Move the store to a commit of its repository, after a backup of its databases. When the
   * new version does not answer, the one before it comes back.
   *
   * @param commit The full id of the commit; the last one of the main branch by default.
   * @throws {CommandError} If the commit is not one of the main branch, or the update failed.
   */
  async update(commit?: string): Promise<void> {
    if (commit !== undefined && !COMMIT.test(commit)) {
      throw new CommandError("Give the full id of a commit.");
    }
    const before = await this.#head();
    await this.runner.run(["git", "fetch", "--quiet", "origin"]);
    const target =
      commit ?? (await this.runner.run(["git", "rev-parse", "origin/HEAD"], { capture: true }));
    // GitHub's key can start an update, but only of what was merged.
    await this.runner
      .run(["git", "merge-base", "--is-ancestor", target, "origin/HEAD"])
      .catch(() => Promise.reject(new CommandError("This commit is not in the main branch.")));
    // What was installed on this server is not in the repository: the copy brings it back.
    const mine = await this.#packages.changedHere();
    await this.#replace("update", {
      change: async (copy) => {
        this.#packages.clear(mine);
        await this.#checkout(target);
        // The repository may leave its theme to npm from this commit on.
        const themes = this.#packages.missingFrom(copy).filter((folder) => !isModule(folder));
        const kept = this.#packages.hasTheme() ? mine : [...new Set([...mine, ...themes])];
        if (kept.length > 0) await this.#packages.bringBack(copy, kept);
      },
      undo: async (copy) => {
        await this.#checkout(before);
        this.#packages.restore(copy);
      },
    });
    // The next command runs with the tools of the new version.
    await this.runner.run(["npm", "run", "--silent", "tools"]);
    this.log(`The store runs on ${target.slice(0, 7)}`);
  }

  /**
   * Install, update or remove themes and modules, and put the result in service: one build and one
   * start for all of them. When the store does not answer, it comes back as it was.
   *
   * @param action What to do.
   * @param names The packages.
   * @param options What installs them, and whether one that the store changed is left as it is
   *   instead of stopping everything.
   * @throws {CommandError} If the images come from a registry, a module to remove is in use, or the
   *   change failed.
   */
  async change(
    action: PackageAction,
    names: readonly string[],
    options: { packages?: Pick<Packages, "prepare">; isLenient?: boolean } = {},
  ): Promise<void> {
    const { packages = this.#packages, isLenient = false } = options;
    const stack = this.#stack(this.#env());
    if (stack.isFromRegistry) {
      throw new CommandError(
        "The images of this store are built elsewhere: change its modules in its repository.",
      );
    }
    if (action === "remove") await this.#refuseUsed(names, stack);
    const change = await packages.prepare(action, names, isLenient);
    try {
      if (change.names.length === 0) return this.log("There is nothing to change");
      await this.#replace("modules", {
        change: change.apply,
        undo: async (copy) => this.#packages.restore(copy),
      });
      this.log("The store runs with this change");
    } finally {
      change.dispose();
    }
  }

  /** @returns Whether a store runs, or ran, on this server. */
  async isDeployed(): Promise<boolean> {
    const env = readEnv(this.root);
    return env !== null && (await this.#stack(env).hasData());
  }

  /**
   * Change the code of the store, build it while the store runs, then put it in service. When the
   * new version does not answer, the one before it comes back.
   *
   * @param reason Why, which ends the name of the backup made first.
   * @param steps How to change the code, and how to undo it, from a copy of the packages.
   * @throws {CommandError} If the new version is not in service.
   */
  async #replace(
    reason: "update" | "modules",
    steps: { change: (copy: string) => Promise<void>; undo: (copy: string) => Promise<void> },
  ): Promise<void> {
    setup(this.root);
    const env = this.#env();
    const release = env.get("RELEASE") ?? "latest";
    const saved = await this.#saveCopy(reason, this.#stack(env), false);
    const copy = join(saved, CODE);
    let isStarted = false;
    try {
      await steps.change(copy);
      setup(this.root);
      const next = this.#env();
      await this.#prepare(next);
      isStarted = true;
      await this.#start(this.#stack(next));
    } catch (error) {
      // The last message says why: it is the one that the alert of a night update repeats.
      const why = `The change failed: ${error instanceof Error ? error.message : String(error)}`;
      this.log(why);
      await steps.undo(copy);
      // The version before may read other variables than the new one.
      const previous = new EnvFile(readFileSync(join(saved, "env"), "utf8"));
      previous.set("RELEASE", release);
      previous.save(join(this.root, ".env"));
      if (!isStarted) throw new CommandError(`${why} Nothing changed in the store that runs.`);
      this.log("Going back to the version before it");
      await this.#start(this.#stack(previous));
      await this.#openPages(this.#stack(previous));
      throw new CommandError(`${why} The store runs on its previous version again.`);
    }
    const now = this.#env();
    const stack = this.#stack(now);
    await this.#openPages(stack);
    await stack.forgetImages([now.get("RELEASE")!, release]);
  }

  /** Save `.env`, the databases and the uploaded files on this server. */
  async backup(): Promise<void> {
    await this.#saveCopy("manual", this.#stack(this.#env()));
  }

  /**
   * Replace the data of the store with a backup.
   *
   * @param name A folder of `.store/backups`, or `latest` for the last nightly backup.
   * @throws {CommandError} If there is no such backup, or the address typed is not the store's.
   */
  async restore(name: string): Promise<void> {
    const env = this.#env();
    this.#source(name);
    const stack = this.#stack(env);
    const { products, operators } = await stack.state();
    if (products + operators > 0) {
      await this.#saveCopy("restore", stack);
      await this.#confirmReplacement(env);
    }
    await this.#import(env, name);
    this.#tellAddresses(env);
  }

  /** @returns The `.env` of the store. */
  #env(): EnvFile {
    const env = readEnv(this.root);
    if (!env) throw new CommandError("There is no .env in this folder.");
    return env;
  }

  #stack(env: EnvFile): Stack {
    return new Stack(env, this.runner);
  }

  /** Copy to `.env` the variables of the environment that a store knows. */
  #takeVariables(env: EnvFile): void {
    for (const name of env.names()) {
      const value = this.variables[name];
      if (value !== undefined && value !== (env.get(name) ?? "")) env.set(name, value);
    }
  }

  /** @param commit Where the code of the store goes, whatever this server changed in it. */
  async #checkout(commit: string): Promise<void> {
    await this.runner.run(["git", "checkout", "--quiet", "--force", "--detach", commit]);
  }

  get #packages(): Packages {
    return new Packages(this.root, this.runner, this.log);
  }

  /** @returns The commit of the folder. */
  #head(): Promise<string> {
    return this.runner.run(["git", "rev-parse", "HEAD"], { capture: true });
  }

  /**
   * Name what is about to run. Themes and modules that are only on this server give another name,
   * so that the images of the version before stay there to come back to.
   *
   * @param isFromRegistry Whether the images come from the repository, whatever this server has.
   * @returns The tag of the images.
   */
  async #release(isFromRegistry = false): Promise<string> {
    // Without Git, the packages are all there is to tell two releases apart.
    const head = await this.#head().catch(() => null);
    if (head && (isFromRegistry || (await this.#packages.changedHere()).length === 0)) return head;
    return `${head ?? "store"}-${this.#packages.fingerprint()}`;
  }

  /**
   * Save the settings, with the release they are for, and get its images.
   *
   * @throws {CommandError} If no container could reach the database, or an image has a problem.
   */
  async #prepare(env: EnvFile): Promise<void> {
    const problem = databaseProblem(env.get("DATABASE_URL") ?? "postgres://postgres");
    if (problem) throw new CommandError(`DATABASE_URL: ${problem}`);
    const { isFromRegistry } = this.#stack(env);
    if (!isFromRegistry) await this.#packages.lockMissing();
    env.set("RELEASE", await this.#release(isFromRegistry));
    env.save(join(this.root, ".env"));
    // Docker would make the folders that it cannot find, for its own user.
    installerFolders(this.root);
    this.log("Preparing the images");
    await this.#stack(env).prepare();
  }

  /** @param stack The store. @param answers What a new one starts with. */
  async #start(stack: Stack, answers?: FirstAnswers): Promise<void> {
    this.log("Updating the database and starting the store");
    await stack.start(answers);
  }

  /** Get the pages ready. The store works without it, so a failure stops nothing. */
  async #openPages(stack: Stack): Promise<void> {
    this.log("Preparing the most visited pages");
    try {
      const { opened, failed, skipped } = await stack.openPages();
      const others = [failed && `${failed} failed`, skipped && `${skipped} left for later`];
      this.log([`${opened} pages are ready`, ...others.filter(Boolean)].join(", "));
    } catch {
      this.log("The pages were not prepared: each one is slower the first time it opens.");
    }
  }

  /** @returns Whether a backup filled the empty database. */
  async #restoreInstead(env: EnvFile): Promise<boolean> {
    const local = this.#localBackups().filter((name) => !name.endsWith("-configure"));
    const options: Record<string, string> = { no: "No: start with an empty store" };
    if (env.get("RESTIC_REPOSITORY")) options[LATEST] = "The last nightly backup";
    for (const name of local) options[name] = `The copy kept here, ${name}`;
    if (Object.keys(options).length === 1) return false;
    const answer = await this.prompter.choice({
      name: "MODULER_RESTORE",
      label: "The database is empty. Restore a backup?",
      options,
      current: "no",
    });
    if (answer === "no") return false;
    await this.#import(env, answer);
    this.#tellAddresses(env);
    return true;
  }

  /** @returns The file of a backup, or null for the last nightly one. */
  #source(name: string): string | null {
    if (name === LATEST) return null;
    const file = join(this.#folder, name, "data.tar");
    if (!this.#localBackups().includes(name) || !existsSync(file)) {
      const known = this.#localBackups().join(", ") || "none";
      throw new CommandError(`There is no backup "${name}". Those kept here: ${known}`);
    }
    return file;
  }

  /** @param env The `.env` of the store. @param name The backup that replaces its data. */
  async #import(env: EnvFile, name: string): Promise<void> {
    const source = this.#source(name);
    const stack = this.#stack(env);
    this.log("Restoring the backup");
    mkdirSync(this.#folder, { recursive: true, mode: 0o700 });
    // The images of a registry have the modules of the repository.
    if (!stack.isFromRegistry && (await this.#restorePackages(stack, name))) {
      await this.#prepare(env);
    }
    await stack.removeApps();
    const uploads = join(this.#folder, "uploads.tar");
    try {
      await stack.import(source, uploads);
    } finally {
      rmSync(uploads, { force: true });
    }
    await this.#start(stack);
    await this.#openPages(stack);
  }

  /**
   * Take from a backup the themes and the modules that this folder does not have. Git does not keep
   * those of npm, and the data of the store counts on them.
   *
   * @param stack The store.
   * @param name The backup.
   * @returns Whether there were some.
   */
  async #restorePackages(stack: Stack, name: string): Promise<boolean> {
    const work = mkdtempSync(join(this.root, ".store", "restored-"));
    try {
      let from = join(this.#folder, name, CODE);
      if (name === LATEST) {
        from = join(work, CODE);
        mkdirSync(from);
        await stack.exportCode(join(work, "code.tar"));
        await this.runner.run(["tar", "-xf", join(work, "code.tar"), "-C", from]);
      }
      const missing = this.#packages.missingFrom(from);
      if (missing.length === 0) return false;
      try {
        await this.#packages.bringBack(from, missing);
      } catch (error) {
        this.#packages.clear(missing);
        throw error;
      }
      return true;
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  /** @returns The modules that a new store starts with, as the operator chose them. */
  async #askModules(stack: Stack): Promise<string[]> {
    if (stack.isFromRegistry) return [];
    return askModules(this.prompter, this.#packages, this.log);
  }

  /**
   * Install what the store lacks to be built.
   *
   * @param modules The modules that it starts with. A store without any theme gets the first one.
   * @param stack The store.
   * @returns Whether something was missing.
   */
  async #installFirst(modules: readonly string[], stack: Stack): Promise<boolean> {
    // The images of a registry have the themes of the repository.
    if (stack.isFromRegistry) return false;
    const names = this.#packages.hasTheme() ? modules : [FIRST_THEME, ...modules];
    const missing = names.filter((name) => !existsSync(join(this.root, folderOf(fullName(name)))));
    return missing.length > 0 && this.#packages.change("install", missing);
  }

  /** @throws {CommandError} If the store works with one of these packages. */
  async #refuseUsed(names: readonly string[], stack: Stack): Promise<void> {
    const used = await stack.used();
    const folder = names.map((name) => folderOf(fullName(name))).find((one) => used.includes(one));
    if (!folder) return;
    throw new CommandError(
      isModule(folder)
        ? `The store uses ${folder}: turn it off in the admin first.`
        : `The store shows ${folder}: choose another theme in the admin first.`,
    );
  }

  get #folder(): string {
    return join(this.root, ".store", "backups");
  }

  /** @returns The names of the backups kept on this server, the last one first. */
  #localBackups(): string[] {
    if (!existsSync(this.#folder)) return [];
    return readdirSync(this.#folder, { withFileTypes: true })
      .flatMap((entry) => (entry.isDirectory() ? [entry.name] : []))
      .sort()
      .reverse();
  }

  /**
   * Save `.env`, the themes and the modules, and the data if there is a stack.
   *
   * @param reason Why, which ends the name of the folder.
   * @param stack Where the data is.
   * @param withUploads Whether the uploaded files are saved too.
   * @returns The folder of the copy.
   */
  async #saveCopy(reason: string, stack?: Stack, withUploads = true): Promise<string> {
    const name = `${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}-${reason}`;
    const folder = join(this.#folder, name);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    this.#env().save(join(folder, "env"));
    this.#packages.save(join(folder, CODE));
    if (stack) {
      this.log(`Saving the data in .store/backups/${name}`);
      await stack.export(join(folder, "data.tar"), withUploads);
    }
    // Only the copies made by themselves go: nobody asked for them.
    for (const kind of AUTOMATIC) {
      const old = this.#localBackups().filter((other) => other.endsWith(kind));
      for (const other of old.slice(KEPT)) {
        rmSync(join(this.#folder, other), { recursive: true });
      }
    }
    return folder;
  }

  /** @throws {CommandError} If the address typed is not the store's. */
  async #confirmReplacement(env: EnvFile): Promise<void> {
    const name = env.get("STORE_ADDRESS")!;
    const answer = await this.prompter.text({
      name: "MODULER_REPLACE_STORE",
      label: `This deletes the data of "${name}" from this server. Type its address to go on`,
      check: (text) => (text === name ? undefined : `The address is "${name}".`),
    });
    if (answer !== name) throw new CommandError("Stopped: the store was not changed.");
  }

  /** @returns The first operator of the store. */
  async #askOperator(): Promise<{ email: string; password: string }> {
    const email = await this.prompter.text({
      name: "MODULER_OPERATOR_EMAIL",
      label: "Email of the first operator",
      check: (text) => (/^[^\s@]+@[^\s@]+$/.test(text) ? undefined : "Write an email address."),
    });
    const password = await this.prompter.text({
      name: "MODULER_OPERATOR_PASSWORD",
      label: `Their password, ${PASSWORD_LENGTH} characters at least`,
      isSecret: true,
      check: (text) =>
        text.length >= PASSWORD_LENGTH ? undefined : `${PASSWORD_LENGTH} characters at least.`,
    });
    return { email, password };
  }

  #tellAddresses(env: EnvFile): void {
    this.log(`Store: https://${env.get("STORE_ADDRESS")}`);
    this.log(`Admin: https://${env.get("ADMIN_ADDRESS")}`);
    this.log("Set up a second factor in your profile: the admin stays closed without one.");
    const profiles = env.get("COMPOSE_PROFILES") ?? "";
    if (profiles.includes("analytics") || profiles.includes("marketing")) {
      this.log("To connect Umami or Dittofeed, install its module and turn it on in the admin.");
    }
  }
}
