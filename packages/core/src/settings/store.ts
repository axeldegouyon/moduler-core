import { randomBytes } from "node:crypto";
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
} from "@moduler/config";
import { sql, type Transaction } from "kysely";
import { type Db, json, lockKey } from "../platform/database.js";
import type { Tables } from "../tables.js";

/** Every change of the settings waits for the others: each one is checked on the full result. */
const LOCK = "store_setting";
/** The row that holds the regions, the languages and the theme. */
const SETUP_KEY = "setup";
/** What PostgreSQL tells every server of the store when a setting changes. */
export const SETTINGS_CHANNEL = "moduler_settings";

/** A module, as the store keeps it. */
export interface ModuleRow {
  family: ModuleFamily;
  name: string;
  is_active: boolean;
  settings: Record<string, unknown>;
  /** The keys of its account, encrypted. */
  secrets: string | null;
}

/** Everything that the operators decided. */
export interface StoreState {
  settings: StoreSettings;
  setup: StoreSetup;
  modules: readonly ModuleRow[];
}

/** What a new store sells with until its operator chooses a payment. */
const NO_PAYMENT: ModuleRow = {
  family: "payment",
  name: "system",
  is_active: true,
  settings: {},
  secrets: null,
};

/** What the operator answered when they opened the store. */
export interface FirstState {
  setup?: Partial<StoreSetupInput>;
  /** The modules that it starts with; orders without payment by default. */
  modules?: readonly ModuleRow[];
}

interface SettingRow {
  key: string;
  value: unknown;
  updated_by: string | null;
  updated_at: Date;
}

/** Keeps what the operators decide. */
export class SettingsStore {
  /**
   * @param db The database.
   * @param onChange Reads the settings again on this server, before the operator gets an answer.
   */
  constructor(
    private readonly db: Db,
    private readonly onChange: () => Promise<StoreState>,
  ) {}

  /** Read the settings again on this server, in case another one has just changed them. */
  async refresh(): Promise<void> {
    await this.onChange();
  }

  /** @returns What the operators decided, as the database has it. */
  async read(): Promise<StoreState> {
    const [rows, modules] = await Promise.all([
      settingRows(this.db),
      this.db
        .selectFrom("store_module")
        .select(["key", "is_active", "settings", "secrets"])
        .orderBy("key")
        .execute(),
    ]);
    const values = valuesOf(rows);
    return {
      settings: readSettings(values).settings,
      setup: SETUP_KEY in values ? checkSetup(values[SETUP_KEY]) : newSetup("store"),
      modules: modules.map(({ key, ...row }) => {
        const [family, name] = key.split(":") as [ModuleFamily, string];
        return { family, name, ...row };
      }),
    };
  }

  /**
   * Open the store. A store that is already open does not change.
   *
   * @param first What its operator answered.
   */
  async open({ setup, modules = [NO_PAYMENT] }: FirstState = {}): Promise<void> {
    await this.#write(async (db) => {
      const rows = await settingRows(db);
      if (rows.some(({ key }) => key === SETUP_KEY)) return;
      const value = newSetup(`store-${randomBytes(4).toString("hex")}`, setup);
      await saveSettings(db, { [SETUP_KEY]: value }, null);
      for (const module of modules) await saveModule(db, module, null);
    });
  }

  /**
   * Write the settings that the store does not have yet.
   *
   * @param base What the store is, besides its settings.
   * @param answers What the operator answered. They do not replace a setting that is there.
   * @returns The settings that were added, and those that this version refuses.
   * @throws {SettingsError} If an answer is wrong.
   */
  async fill(
    base: BaseConfig,
    answers: SettingValues = {},
  ): Promise<{ added: string[]; refused: string[] }> {
    return this.#write(async (db) => {
      const known = valuesOf(await settingRows(db));
      const isMissing = (key: string) => !(key in known);
      // An answer about a setting that an operator can already change is an old one.
      const wanted = Object.fromEntries(Object.entries(answers).filter(([key]) => isMissing(key)));
      const values = settingValues(changeSettings(base, defaultSettings(), wanted));
      const added = Object.keys(values).filter(isMissing);
      await saveSettings(db, pick(values, added), null);
      return { added, refused: readSettings(known).refused };
    });
  }

  /**
   * Change several settings, or none if one is wrong.
   *
   * @param base What the store is, besides its settings.
   * @param changes The new values; null for the default one.
   * @param operatorId Who changes them.
   * @returns The settings before and after.
   * @throws {SettingsError} If a value is wrong.
   */
  async change(
    base: BaseConfig,
    changes: SettingValues,
    operatorId: string,
  ): Promise<{ before: StoreSettings; after: StoreSettings }> {
    return this.#write(async (db) => {
      const { settings: before } = readSettings(valuesOf(await settingRows(db)));
      const after = changeSettings(base, before, changes);
      await saveSettings(db, pick(settingValues(after), Object.keys(changes)), operatorId);
      return { before, after };
    });
  }

  /** @param setup The regions, the languages and the theme. @param operatorId Who changes them. */
  async saveSetup(setup: StoreSetup, operatorId: string): Promise<void> {
    await this.#write((db) => saveSettings(db, { [SETUP_KEY]: setup }, operatorId));
  }

  /**
   * Save the account of a module.
   *
   * @param row The module.
   * @param turnOff The modules of its family that it replaces.
   * @param operatorId Who changes it; null for a command.
   */
  async saveModule(
    row: ModuleRow,
    turnOff: readonly string[],
    operatorId: string | null,
  ): Promise<void> {
    await this.#write(async (db) => {
      await saveModule(db, row, operatorId);
      await stopModules(db, row.family, turnOff, operatorId);
    });
  }

  /** Turn modules off. @see {@link saveModule} */
  async turnOff(
    family: ModuleFamily,
    names: readonly string[],
    operatorId: string | null,
  ): Promise<void> {
    await this.#write((db) => stopModules(db, family, names, operatorId));
  }

  /** @returns When each setting was last changed. */
  async changedAt(): Promise<ReadonlyMap<string, Date>> {
    return new Map((await settingRows(this.db)).map((row) => [row.key, row.updated_at]));
  }

  /**
   * Run something that writes in the tables of the settings by itself, such as an install script.
   *
   * @param work What it does.
   * @returns What it returns.
   */
  async write<T>(work: (db: Transaction<Tables>) => Promise<T>): Promise<T> {
    return this.#write(work);
  }

  /** @param work What to write, alone. @returns What it returns, once this server knows it. */
  async #write<T>(work: (db: Transaction<Tables>) => Promise<T>): Promise<T> {
    const result = await this.db.transaction().execute(async (db) => {
      await lockKey(db, LOCK);
      const done = await work(db);
      await sql`select pg_notify(${SETTINGS_CHANNEL}, '')`.execute(db);
      return done;
    });
    await this.onChange();
    return result;
  }
}

/** @param module A module. @returns Its key in the database. */
export function moduleKey({ family, name }: Pick<ModuleRow, "family" | "name">): string {
  return `${family}:${name}`;
}

/** @param db The database. @returns The settings that it has. */
function settingRows(db: Db): Promise<SettingRow[]> {
  return db.selectFrom("store_setting").selectAll().execute();
}

/** @param rows Settings. @returns Their values. */
function valuesOf(rows: readonly SettingRow[]): Record<string, unknown> {
  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}

/** @param values Values. @param keys Those to keep. @returns These ones only. */
function pick(values: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, values[key]]));
}

/** @param db A transaction. @param values The settings to write. @param operatorId Who asked. */
async function saveSettings(
  db: Db,
  values: Record<string, unknown>,
  operatorId: string | null,
): Promise<void> {
  const rows = Object.entries(values).map(([key, value]) => ({
    key,
    value: value === null || value === undefined ? null : json(value),
    updated_by: operatorId,
  }));
  if (rows.length === 0) return;
  await db
    .insertInto("store_setting")
    .values(rows)
    .onConflict((conflict) =>
      conflict.column("key").doUpdateSet((row) => ({
        value: row.ref("excluded.value"),
        updated_by: row.ref("excluded.updated_by"),
        updated_at: sql`now()`,
      })),
    )
    .execute();
}

/** @param db A transaction. @param row A module. @param operatorId Who asked. */
async function saveModule(db: Db, row: ModuleRow, operatorId: string | null): Promise<void> {
  const values = {
    is_active: row.is_active,
    settings: json(row.settings),
    secrets: row.secrets,
    updated_by: operatorId,
  };
  await db
    .insertInto("store_module")
    .values({ key: moduleKey(row), ...values })
    .onConflict((conflict) =>
      conflict.column("key").doUpdateSet({ ...values, updated_at: sql`now()` }),
    )
    .execute();
}

/** @param db A transaction. @param family A family. @param names The modules to turn off. */
async function stopModules(
  db: Db,
  family: ModuleFamily,
  names: readonly string[],
  operatorId: string | null,
): Promise<void> {
  if (names.length === 0) return;
  await db
    .updateTable("store_module")
    .set({ is_active: false, updated_by: operatorId, updated_at: sql`now()` })
    .where(
      "key",
      "in",
      names.map((name) => moduleKey({ family, name })),
    )
    .execute();
}
