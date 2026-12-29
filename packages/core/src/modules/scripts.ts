import {
  type InstalledModule,
  moduleFolder,
  MODULES_FOLDER,
  type PackageScript,
  type ScriptContext,
} from "@moduler/config";
import { THEMES_FOLDER } from "@moduler/config/theme";
import { CompiledQuery, sql, type Transaction } from "kysely";
import { notAllowed } from "../platform/errors.js";
import { moduleKey, type SettingsStore, type StoreState } from "../settings/index.js";
import type { Tables } from "../tables.js";
import type { StoreTheme } from "../themes/index.js";
import type { ModuleRegistry } from "./registry.js";

type Query = ScriptContext["query"];

interface Dependencies {
  registry: Pick<ModuleRegistry, "list" | "activeFolders">;
  themes: Readonly<Record<string, StoreTheme>>;
  settings: Pick<SettingsStore, "write">;
  state: StoreState;
}

/** A theme or a module, with its scripts. */
interface Scripted {
  folder: string;
  install?: PackageScript;
  remove?: PackageScript;
  /** Where its tables are; a theme has none. */
  schema?: string;
  dataWith: (query: Query) => ScriptContext["data"];
}

/** Runs the scripts of the themes and of the modules, each one in a transaction. */
export class PackageScripts {
  /** @param deps What the store has installed. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Run every install script. They run at each deployment, and change nothing the second time.
   *
   * @throws If one fails; the message names it.
   */
  async install(): Promise<void> {
    for (const one of this.#packages()) if (one.install) await this.#run(one, "install");
  }

  /**
   * Run the remove script of a theme or of a module, before its folder goes.
   *
   * @param folder Its folder, such as `local/modules/email-smtp`.
   * @param keepsData Whether the store keeps what it wrote, to find it again if it comes back.
   * @throws {StoreError} If the store uses it, or does not have it.
   */
  async remove(folder: string, keepsData: boolean): Promise<void> {
    const found = this.#packages().find((one) => one.folder === folder);
    if (!found?.remove) throw notAllowed(`The store has no ${folder}`);
    const { registry, state } = this.deps;
    const used = [...registry.activeFolders(state), `${THEMES_FOLDER}/${state.setup.theme}`];
    if (used.includes(folder)) throw notAllowed(`The store works with ${folder}`);
    await this.#run(found, "remove", keepsData);
  }

  /** @returns The themes, then the modules. */
  #packages(): Scripted[] {
    const { registry, themes } = this.deps;
    return [
      ...Object.entries(themes).map(([name, { install, remove }]) => ({
        ...{ folder: `${THEMES_FOLDER}/${name}`, install, remove },
        dataWith: (query: Query) => themeData(query, name, themes),
      })),
      ...registry.list().map(({ definition, install, remove }) => ({
        ...{ folder: `${MODULES_FOLDER}/${moduleFolder(definition)}`, install, remove },
        schema: schemaOf(definition),
        dataWith: (query: Query) => moduleData(query, definition),
      })),
    ];
  }

  /** @param one A package. @param name Its script. @param keepsData What `remove` is told. */
  async #run(
    { folder, schema, dataWith, ...scripts }: Scripted,
    name: "install" | "remove",
    keepsData = false,
  ): Promise<void> {
    try {
      await this.deps.settings.write(async (db) => {
        if (schema) {
          if (name === "install")
            await sql`create schema if not exists ${sql.id(schema)}`.execute(db);
          await sql`select set_config('search_path', ${`${schema}, public`}, true)`.execute(db);
        }
        const query = queryOf(db);
        const data = dataWith(query);
        const keep = async () => undefined;
        await scripts[name]!({
          data: keepsData ? { ...data, remove: keep } : data,
          keepsData,
          query,
        });
      });
    } catch (error) {
      throw new Error(`${folder}/${name}: ${(error as Error).message}`, { cause: error });
    }
  }
}

/** @param module A module. @returns The schema of its tables, such as `module_payment_stripe`. */
export function schemaOf(module: InstalledModule["definition"]): string {
  return `module_${moduleFolder(module).replaceAll("-", "_")}`;
}

/** @param db A transaction. @returns What runs the SQL of a script in it. */
function queryOf(db: Transaction<Tables>): Query {
  return async <Row>(statement: string, values: readonly unknown[] = []) =>
    (await db.executeQuery<Row>(CompiledQuery.raw(statement, [...values]))).rows;
}

/** @param query Runs SQL. @param definition A module. @returns What the store keeps about it. */
function moduleData(
  query: Query,
  definition: InstalledModule["definition"],
): ScriptContext["data"] {
  const key = moduleKey(definition);
  return {
    add: async () => {
      await query("insert into store_module (key) values ($1) on conflict (key) do nothing", [key]);
    },
    remove: async () => {
      // What the store keeps for the module points to this row, and goes with it.
      await query("delete from store_module where key = $1", [key]);
      await query(`drop schema if exists "${schemaOf(definition)}" cascade`);
    },
  };
}

/** @param query Runs SQL. @param name A theme. @param themes All of them. @returns What the store keeps about it. */
function themeData(
  query: Query,
  name: string,
  themes: Dependencies["themes"],
): ScriptContext["data"] {
  const others = Object.entries(themes).flatMap(([other, theme]) =>
    other === name ? [] : [theme.content],
  );
  const { texts, pictures } = themes[name]!.content;
  const onlyHere = (names: readonly string[], known: readonly string[]) =>
    names.filter((one) => !known.includes(one));
  const ownTexts = onlyHere(
    Object.keys(texts.en),
    others.flatMap((content) => Object.keys(content.texts.en)),
  );
  const ownPictures = onlyHere(
    pictures,
    others.flatMap((content) => content.pictures),
  );
  return {
    add: async () => {
      await query(
        `update store_setting set value = jsonb_set(value, '{theme}', to_jsonb($1::text)),
           updated_at = now()
         where key = 'setup' and not (value->>'theme' = any($2::text[]))`,
        [name, Object.keys(themes)],
      );
    },
    remove: async () => {
      await query("delete from shop_text where name = any($1::text[])", [ownTexts]);
      await query("delete from shop_picture where name = any($1::text[])", [ownPictures]);
    },
  };
}
