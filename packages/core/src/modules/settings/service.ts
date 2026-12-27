import { randomBytes } from "node:crypto";
import type { Context } from "@medusajs/framework/types";
import { InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils";
import {
  type BaseConfig,
  changeSettings,
  checkSetup,
  defaultSettings,
  type ModuleFamily,
  newSetup,
  readSettings,
  type SettingValues,
  settingValues,
  type StoreSettings,
  type StoreSetup,
  type StoreSetupInput,
} from "@modulerjs/config";
import { lockKey, sql } from "../../lib/sql";
import { StoreModule, StoreSetting } from "./models";

/** How long a process trusts what it read, and so how late it follows a change made by another. */
const FRESH_MS = 5_000;

/** Serializes the changes. */
const LOCK = "store_setting";
/** The row of the regions, the languages and the design. No setting has a path without a dot. */
const SETUP_KEY = "setup";

/** What the operators said about a module. */
export interface ModuleRow {
  family: ModuleFamily;
  name: string;
  is_active: boolean;
  settings: Record<string, unknown>;
  /** The keys of the account, encrypted; null while there is none. */
  secrets: string | null;
}

/** Everything that the operators decide about the store itself. */
export interface StoreState {
  settings: StoreSettings;
  setup: StoreSetup;
  modules: readonly ModuleRow[];
}

/** Orders without payment. Without it, a new store could not even place an order to try itself. */
const NO_PAYMENT: ModuleRow = {
  family: "payment",
  name: "system",
  is_active: true,
  settings: {},
  secrets: null,
};

/** What a store starts with, besides its settings. */
export interface FirstState {
  setup?: Partial<StoreSetupInput>;
  /** The modules that are turned on; only orders without payment by default. */
  modules?: readonly ModuleRow[];
}

/** A setting as the database holds it. */
export interface SettingRow {
  key: string;
  value: unknown;
  updated_by: string | null;
  updated_at: Date;
}

/** The settings, the regions, the languages, the design and the modules of the store. */
export default class SettingsModuleService extends MedusaService({ StoreSetting, StoreModule }) {
  // Not `#` fields: Medusa's tests reach the service through a proxy, which cannot read them.
  private known: { state: StoreState; text: string; readAt: number } | null = null;
  private reading: Promise<StoreState> | null = null;
  /** Counts the changes of this process, so that a reading older than one is not kept. */
  private changes = 0;

  /**
   * Get what the operators decided. Every process follows a change within a few seconds.
   *
   * @returns The state of the store; the same object until something changes.
   */
  async current(): Promise<StoreState> {
    if (this.known && Date.now() - this.known.readAt < FRESH_MS) return this.known.state;
    this.reading ??= this.refresh();
    return this.reading;
  }

  /** @returns The state as it is now, for an answer that is kept somewhere else. */
  async latest(): Promise<StoreState> {
    this.forget();
    return this.current();
  }

  /**
   * Write the setup and the modules of a new store. A store that has them keeps them.
   *
   * @param first What the operator said when they opened the store.
   * @param sharedContext Medusa's transaction context.
   * @throws {SetupError} If the regions or the languages are refused.
   */
  @InjectTransactionManager()
  async open(
    { setup, modules = [NO_PAYMENT] }: FirstState = {},
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    await lockKey(sharedContext, LOCK);
    const rows = await this.rows(sharedContext);
    if (rows.some(({ key }) => key === SETUP_KEY)) return;
    const value = newSetup(`store-${randomBytes(4).toString("hex")}`, setup);
    await this.write([SETUP_KEY], { [SETUP_KEY]: value }, null, sharedContext);
    for (const module of modules) await this.writeModule(module, null, sharedContext);
    this.forget();
  }

  /**
   * Write the settings that the database does not have yet: all of them in a new store, and those
   * that a new version adds. The others keep their value.
   *
   * @param base What is known of the store besides its settings.
   * @param answers Values to use instead of the defaults, by path.
   * @param sharedContext Medusa's transaction context.
   * @returns The settings that were written, and those whose value this version does not accept.
   * @throws {SettingsError} If an answer is refused; the message names it.
   */
  @InjectTransactionManager()
  async fill(
    base: BaseConfig,
    answers: SettingValues = {},
    @MedusaContext() sharedContext: Context = {},
  ): Promise<{ added: string[]; refused: string[] }> {
    await lockKey(sharedContext, LOCK);
    const rows = await this.rows(sharedContext);
    const isMissing = (key: string) => !rows.some((row) => row.key === key);
    // An answer about a setting that an operator can already change is an old one.
    const wanted = Object.fromEntries(Object.entries(answers).filter(([key]) => isMissing(key)));
    const values = settingValues(changeSettings(base, defaultSettings(), wanted));
    const added = Object.keys(values).filter(isMissing);
    await this.write(added, values, null, sharedContext);
    this.forget();
    return { added, refused: readSettings(valuesOf(rows)).refused };
  }

  /**
   * Replace the regions, the languages and the design of the store.
   *
   * @param setup The setup, already checked.
   * @param operatorId Who changes it.
   */
  async saveSetup(setup: StoreSetup, operatorId: string): Promise<void> {
    await this.store(async (context) => {
      await this.write([SETUP_KEY], { [SETUP_KEY]: setup }, operatorId, context);
    });
  }

  /**
   * Save what an operator said about a module.
   *
   * @param row The module, with its keys already encrypted.
   * @param turnOff The modules of its family that it replaces, by name.
   * @param operatorId Who changes it; null for a command of the server.
   */
  async saveModule(
    row: ModuleRow,
    turnOff: readonly string[],
    operatorId: string | null,
  ): Promise<void> {
    await this.store(async (context) => {
      await this.writeModule(row, operatorId, context);
      await this.stopModules(row.family, turnOff, operatorId, context);
    });
  }

  /**
   * Turn modules off, and keep their accounts.
   *
   * @param family Their family.
   * @param names Their names.
   * @param operatorId Who does it; null for a command of the server.
   */
  async turnOff(
    family: ModuleFamily,
    names: readonly string[],
    operatorId: string | null,
  ): Promise<void> {
    await this.store((context) => this.stopModules(family, names, operatorId, context));
  }

  /**
   * Change settings, all of them or none.
   *
   * @param base What is known of the store besides its settings.
   * @param changes The new values, by path; null gives the default back.
   * @param operatorId Who changes them.
   * @returns The settings before and after.
   * @throws {SettingsError} If a value is refused; the message names each one.
   */
  async change(
    base: BaseConfig,
    changes: SettingValues,
    operatorId: string,
  ): Promise<{ before: StoreSettings; after: StoreSettings }> {
    const before = await this.apply(base, changes, operatorId);
    this.forget();
    return { before, after: (await this.current()).settings };
  }

  /** @returns Every row, by key. */
  @InjectTransactionManager()
  async rowsByKey(
    @MedusaContext() sharedContext: Context = {},
  ): Promise<ReadonlyMap<string, SettingRow>> {
    return new Map((await this.rows(sharedContext)).map((row) => [row.key, row]));
  }

  /** Read both tables at the same moment. @returns Their rows. */
  @InjectTransactionManager()
  protected async everything(
    @MedusaContext() sharedContext: Context = {},
  ): Promise<{ rows: SettingRow[]; modules: ModuleRow[] }> {
    const rows = await this.rows(sharedContext);
    const modules = await sql<(Omit<ModuleRow, "family" | "name"> & { key: string })[]>(
      sharedContext,
      "select key, is_active, settings, secrets from store_module where deleted_at is null order by key",
    );
    return {
      rows,
      modules: modules.map(({ key, ...row }) => {
        const [family, name] = key.split(":") as [ModuleFamily, string];
        return { family, name, ...row };
      }),
    };
  }

  /** Save something in one transaction, then forget what this process knew. */
  private async store(save: (sharedContext: Context) => Promise<void>): Promise<void> {
    await this.inTransaction(save);
    this.forget();
  }

  @InjectTransactionManager()
  protected async inTransaction(
    save: (sharedContext: Context) => Promise<void>,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    await lockKey(sharedContext, LOCK);
    await save(sharedContext);
  }

  /** Save a change in one transaction. @returns The settings before it. */
  @InjectTransactionManager()
  protected async apply(
    base: BaseConfig,
    changes: SettingValues,
    operatorId: string,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<StoreSettings> {
    // Two operators who save at once are checked one after the other, each on the full result.
    await lockKey(sharedContext, LOCK);
    const { settings } = readSettings(valuesOf(await this.rows(sharedContext)));
    const values = settingValues(changeSettings(base, settings, changes));
    await this.write(Object.keys(changes), values, operatorId, sharedContext);
    return settings;
  }

  /** Drop what this process knows, once it changed something. */
  private forget(): void {
    this.changes += 1;
    this.known = null;
    this.reading = null;
  }

  /** Read the rows again. @returns The state, the known object when nothing changed. */
  private async refresh(): Promise<StoreState> {
    const { changes, known } = this;
    try {
      const { rows, modules } = await this.everything();
      const values = valuesOf(rows);
      const sorted = Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1));
      const text = JSON.stringify([sorted, modules]);
      const state =
        known?.text === text
          ? known.state
          : { settings: readSettings(values).settings, setup: setupOf(values), modules };
      if (changes === this.changes) this.known = { state, text, readAt: Date.now() };
      return state;
    } finally {
      if (changes === this.changes) this.reading = null;
    }
  }

  /** @param sharedContext The running transaction. @returns The rows. */
  private rows(sharedContext: Context): Promise<SettingRow[]> {
    // Plain SQL here and below: the ORM does not keep a JSON value that is a text or a number.
    return sql<SettingRow[]>(
      sharedContext,
      "select key, value, updated_by, updated_at from store_setting where deleted_at is null",
    );
  }

  /** Turn modules of a family off, by name. */
  private async stopModules(
    family: ModuleFamily,
    names: readonly string[],
    operatorId: string | null,
    sharedContext: Context,
  ): Promise<void> {
    for (const name of names) {
      await sql(
        sharedContext,
        "update store_module set is_active = false, updated_by = ?, updated_at = now() where key = ?",
        [operatorId, keyOf({ family, name })],
      );
    }
  }

  /** Create or replace the row of a module. */
  private async writeModule(
    { family, name, is_active, settings, secrets }: ModuleRow,
    operatorId: string | null,
    sharedContext: Context,
  ): Promise<void> {
    await sql(
      sharedContext,
      `insert into store_module (key, is_active, settings, secrets, updated_by)
       values (?, ?, ?::jsonb, ?, ?)
       on conflict (key) do update set is_active = excluded.is_active, settings = excluded.settings,
         secrets = excluded.secrets, updated_by = excluded.updated_by, updated_at = now(),
         deleted_at = null`,
      [keyOf({ family, name }), is_active, JSON.stringify(settings), secrets, operatorId],
    );
  }

  /**
   * Create or replace rows.
   *
   * @param keys The settings to write.
   * @param values Every value, by path.
   * @param operatorId Who changes them, or null.
   * @param sharedContext The running transaction.
   */
  private async write(
    keys: string[],
    values: SettingValues,
    operatorId: string | null,
    sharedContext: Context,
  ): Promise<void> {
    for (const key of keys) {
      const value = values[key] ?? null;
      await sql(
        sharedContext,
        `insert into store_setting (key, value, updated_by) values (?, ?::jsonb, ?)
         on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by,
           updated_at = now(), deleted_at = null`,
        [key, value === null ? null : JSON.stringify(value), operatorId],
      );
    }
  }
}

/** @param module A module. @returns The key of its row. */
export function keyOf({ family, name }: Pick<ModuleRow, "family" | "name">): string {
  return `${family}:${name}`;
}

/** @param values The values of the rows. @returns The setup; that of a new store before `open`. */
function setupOf(values: Record<string, unknown>): StoreSetup {
  return SETUP_KEY in values ? checkSetup(values[SETUP_KEY]) : newSetup("store");
}

/** @param rows Rows. @returns Their values, by path. */
function valuesOf(rows: readonly SettingRow[]): Record<string, unknown> {
  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}
