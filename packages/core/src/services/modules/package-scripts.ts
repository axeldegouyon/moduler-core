import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import {
  type InstalledModule,
  moduleFolder,
  MODULES_FOLDER,
  type PackageScript,
  type ScriptContext,
} from "@modulerjs/config";
import { THEMES_FOLDER } from "@modulerjs/config/theme";
import type SettingsModuleService from "../../modules/settings/service";
import { keyOf } from "../../modules/settings/service";
import type { StoreTheme } from "../themes/themes";
import type { ModuleRegistry } from "./module-registry";

type Query = ScriptContext["query"];

/** The transaction of a script, as Knex gives it. */
interface Connection {
  transaction<T>(
    work: (transaction: {
      raw(statement: string, values: readonly unknown[]): Promise<{ rows: unknown[] }>;
    }) => Promise<T>,
  ): Promise<T>;
}

interface Dependencies {
  container: MedusaContainer;
  registry: Pick<ModuleRegistry, "list" | "activeFolders">;
  themes: Readonly<Record<string, StoreTheme>>;
  settings: Pick<SettingsModuleService, "latest">;
}

/** A theme or a module that has scripts. */
interface Scripted {
  folder: string;
  install?: PackageScript;
  remove?: PackageScript;
  /** What Moduler keeps about it, in the transaction of the script. */
  dataWith: (query: Query) => ScriptContext["data"];
}

/** Runs the scripts of the themes and of the modules: what they need in the database, and its end. */
export class PackageScripts {
  /** @param deps What the store has, and its database. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Prepare the database for every theme and every module. It runs at each deployment.
   *
   * @throws {Error} If a script fails; the message names its package, and it changed nothing.
   */
  async install(): Promise<void> {
    for (const { folder, install, dataWith } of this.#packages()) {
      if (install) await this.#run(`${folder}/install`, install, dataWith);
    }
    // The scripts write past the service, which keeps what it read.
    await this.deps.settings.latest();
  }

  /**
   * Delete the data of a theme or of a module.
   *
   * @param folder Its folder, such as `local/modules/payment-paypal`.
   * @throws {MedusaError} If the store does not have it, or works with it.
   * @throws {Error} If its script fails; it then deleted nothing.
   */
  async remove(folder: string): Promise<void> {
    const found = this.#packages().find((one) => one.folder === folder);
    if (!found?.remove) throw refusal(`The store has no ${folder}`);
    const state = await this.deps.settings.latest();
    const used = [
      ...this.deps.registry.activeFolders(state),
      `${THEMES_FOLDER}/${state.setup.theme}`,
    ];
    if (used.includes(folder)) throw refusal(`The store works with ${folder}`);
    await this.#run(`${folder}/remove`, found.remove, found.dataWith);
    await this.deps.settings.latest();
  }

  /** @returns The themes and the modules of the store. */
  #packages(): Scripted[] {
    const { registry, themes } = this.deps;
    return [
      ...Object.entries(themes).map(([name, { install, remove }]) => ({
        ...{ folder: `${THEMES_FOLDER}/${name}`, install, remove },
        dataWith: (query: Query) => themeData(query, name, themes),
      })),
      ...registry.list().map(({ definition, install, remove }) => ({
        ...{ folder: `${MODULES_FOLDER}/${moduleFolder(definition)}`, install, remove },
        dataWith: (query: Query) => moduleData(query, definition),
      })),
    ];
  }

  /** Run a script in one transaction. @throws {Error} If it fails; the message names it. */
  async #run(name: string, script: PackageScript, dataWith: Scripted["dataWith"]): Promise<void> {
    const connection = this.deps.container.resolve(
      ContainerRegistrationKeys.PG_CONNECTION,
    ) as unknown as Connection;
    try {
      await connection.transaction(async (transaction) => {
        const query = async <Row>(statement: string, values: readonly unknown[] = []) =>
          (await transaction.raw(statement, values)).rows as Row[];
        await script({ data: dataWith(query), query });
      });
    } catch (error) {
      throw new Error(`${name}: ${(error as Error).message}`, { cause: error });
    }
  }
}

/** @param query Runs SQL. @param definition A module. @returns What Moduler keeps about it. */
function moduleData(
  query: Query,
  { family, name }: InstalledModule["definition"],
): ScriptContext["data"] {
  const key = keyOf({ family, name });
  return {
    add: async () => {
      await query("insert into store_module (key) values (?) on conflict (key) do nothing", [key]);
    },
    remove: async () => {
      await query("delete from store_module where key = ?", [key]);
      // The emails and the campaigns share their events with every module of the family.
      if (family === "analytics") await query("delete from event_delivery where sink = ?", [name]);
    },
  };
}

/**
 * @param query Runs SQL.
 * @param name A theme.
 * @param themes Those of the store.
 * @returns What Moduler keeps about it.
 */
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
        `update store_setting set value = jsonb_set(value, '{theme}', to_jsonb(?::text)),
           updated_at = now()
         where key = 'setup' and not (value->>'theme' = any(?::text[]))`,
        [name, Object.keys(themes)],
      );
    },
    remove: async () => {
      await query("delete from shop_text where name = any(?::text[])", [ownTexts]);
      await query("delete from shop_picture where name = any(?::text[])", [ownPictures]);
    },
  };
}

/** @param message Why it cannot be done. @returns The refusal. */
const refusal = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
