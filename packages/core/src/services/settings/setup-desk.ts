import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import {
  checkSetup,
  editedLocales,
  PAGE_ROLES,
  type PageRole,
  SetupError,
  type StoreSetup,
  type ThemeContent,
  translationFor,
} from "@moduler/config";
import { languageOf } from "@moduler/languages";
import { LANGUAGES } from "@moduler/languages/interface";
import type PagesModuleService from "../../modules/pages/service";
import type SettingsModuleService from "../../modules/settings/service";
import type ShopModuleService from "../../modules/shop/service";
import type { ModuleRegistry } from "../modules/module-registry";
import type { StorefrontCache } from "../store/storefront-cache";
import type { StoreTheme } from "../themes/themes";

/** Counts the products on sale that no text translates. The database counts: there can be thousands. */
const UNTRANSLATED = `
  select count(*)::int as count from product
  where status = 'published' and deleted_at is null and not exists (
    select 1 from translation
    where reference = 'product' and reference_id = product.id and locale_code = any(?)
      and translation.deleted_at is null
  )`;

/** Runs a statement on the database of the store. */
interface Connection {
  raw(statement: string, values: readonly unknown[]): Promise<{ rows: { count: number }[] }>;
}

/** What a language still needs, for its visitors to read the whole store. */
export interface LanguageState {
  locale: string;
  isLive: boolean;
  /** The pages that are not published in this language. It cannot go live without them. */
  pages: PageRole[];
  /** The texts of the theme that nobody has written in this language. The same goes for them. */
  texts: string[];
  /** How many products are not translated. Visitors read them in the main language. */
  products: number;
}

/** A theme that the store has. */
interface ThemeView {
  name: string;
  title: string;
  version: string | null;
  /** Whether the store shows it. */
  isUsed: boolean;
}

/** The regions and the languages, with what the admin offers to choose. */
export interface SetupForm {
  setup: Omit<StoreSetup, "id" | "theme">;
  languages: LanguageState[];
  /** The languages that the store can speak; each one can also be for one country. */
  supportedLanguages: string[];
  /** The payment modules that are turned on. */
  payments: { name: string; title: string }[];
}

interface Dependencies {
  container: MedusaContainer;
  store: Pick<SettingsModuleService, "latest" | "saveSetup">;
  registry: Pick<ModuleRegistry, "find" | "config">;
  themes: Readonly<Record<string, StoreTheme>>;
  pages: Pick<PagesModuleService, "listPages">;
  shop: Pick<ShopModuleService, "listShopTexts">;
  storefrontCache: Pick<StorefrontCache, "expireSettings">;
  logger: { info(message: string): void };
  /** Gives Medusa the regions, the taxes and the languages. */
  applySetup: () => Promise<void>;
}

/** Shows and changes where the store sells, in which languages, and with which theme. */
export class SetupDesk {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns The setup, the state of each language, and what an operator can choose. */
  async read(): Promise<SetupForm> {
    const { store, registry } = this.deps;
    const state = await store.latest();
    const { defaultLocale, locales, preparing, defaultRegion, regions } = state.setup;
    const active = registry.config(state).base.modules;
    return {
      setup: { defaultLocale, locales, preparing, defaultRegion, regions },
      languages: await this.languages(state.setup),
      supportedLanguages: [...LANGUAGES],
      payments: active
        .filter(({ family }) => family === "payment")
        .map(({ name }) => ({
          name,
          title: registry.find("payment", name)?.definition.title ?? name,
        })),
    };
  }

  /** @returns The themes that the store has. */
  async listThemes(): Promise<ThemeView[]> {
    const { setup } = await this.deps.store.latest();
    return Object.entries(this.deps.themes).map(([name, { title, version }]) => ({
      ...{ name, title: title ?? name, version: version ?? null },
      isUsed: name === setup.theme,
    }));
  }

  /**
   * Replace a part of the setup. The storefront and Medusa follow at once.
   *
   * @param input What changes. The id of the store never does.
   * @param operatorId Who changes it.
   * @returns What changed, for the log.
   * @throws {MedusaError} If something is wrong or not ready; the message names each problem.
   */
  async save(input: Partial<Omit<StoreSetup, "id">>, operatorId: string): Promise<string[]> {
    const { store, storefrontCache, logger, applySetup } = this.deps;
    const { setup: before } = await store.latest();
    const after = this.check({ ...before, ...input, id: before.id });
    this.assertKnown(before, after);
    await this.assertReady(before, after);
    await store.saveSetup(after, operatorId);
    const changes = describe(before, after);
    logger.info(`Store changed by ${operatorId}: ${changes.join("; ")}`);
    await applySetup();
    await storefrontCache.expireSettings();
    return changes;
  }

  /**
   * Show the store with another theme. Everything else stays.
   *
   * @param theme The name of a theme that the store has.
   * @param operatorId Who changes it.
   * @returns What changed, for the log.
   * @throws {MedusaError} If the store has no such theme.
   */
  async useTheme(theme: string, operatorId: string): Promise<string[]> {
    return this.save({ theme }, operatorId);
  }

  /** @param input A setup. @returns It, checked. @throws {MedusaError} If it is wrong. */
  private check(input: unknown): StoreSetup {
    try {
      return checkSetup(input);
    } catch (error) {
      if (!(error instanceof SetupError)) throw error;
      throw refusal(error.message);
    }
  }

  /** @param before The setup before. @param after After. @throws {MedusaError} If the store lacks something new. */
  private assertKnown(before: StoreSetup, after: StoreSetup): void {
    if (after.theme !== before.theme && !Object.hasOwn(this.deps.themes, after.theme)) {
      throw refusal(`The store has no theme "${after.theme}"`);
    }
    const unknown = editedLocales(after).filter(
      (locale) => !LANGUAGES.includes(languageOf(locale)),
    );
    if (unknown.length > 0) {
      const names = LANGUAGES.join(", ");
      throw refusal(`Moduler does not speak ${unknown.join(", ")} yet, only ${names}`);
    }
  }

  /**
   * Refuse to open a language that visitors could not read.
   *
   * @param before The setup before.
   * @param after The setup after.
   * @throws {MedusaError} If a page or a text is missing; the message names them.
   */
  private async assertReady(before: StoreSetup, after: StoreSetup): Promise<void> {
    const opened = after.locales.filter((locale) => !before.locales.includes(locale));
    if (opened.length === 0) return;
    const states = await this.languages(after);
    for (const { locale, pages, texts } of states.filter(({ locale }) => opened.includes(locale))) {
      const missing = [...pages, ...texts];
      if (missing.length > 0) {
        throw refusal(`${locale} cannot be opened yet. It lacks: ${missing.join(", ")}`);
      }
    }
  }

  /** @param setup A setup. @returns What each of its languages lacks. */
  private async languages(setup: StoreSetup): Promise<LanguageState[]> {
    const { pages, shop, themes } = this.deps;
    const locales = editedLocales(setup);
    const content = Object.hasOwn(themes, setup.theme) ? themes[setup.theme].content : null;
    const main = languageOf(setup.defaultLocale);
    const [rows, own, products] = await Promise.all([
      pages.listPages({ role: [...PAGE_ROLES], status: "PUBLISHED" }, { relations: ["texts"] }),
      shop.listShopTexts(),
      Promise.all(
        locales.map((locale) => (languageOf(locale) === main ? 0 : this.untranslated(locale))),
      ),
    ]);
    return locales.map((locale, index) => {
      const isWritten = (role: PageRole) => {
        const page = rows.find((row) => row.role === role);
        return translationFor(byLocale(page?.texts ?? []), locale) !== undefined;
      };
      return {
        locale,
        isLive: setup.locales.includes(locale),
        pages: PAGE_ROLES.filter((role) => !isWritten(role)),
        texts: content ? missingTexts(content, own, locale) : [],
        products: products[index]!,
      };
    });
  }

  /** @param locale A language. @returns How many products on sale have no text in it. */
  private async untranslated(locale: string): Promise<number> {
    const connection = this.deps.container.resolve(
      ContainerRegistrationKeys.PG_CONNECTION,
    ) as unknown as Connection;
    const { rows } = await connection.raw(UNTRANSLATED, [[locale, languageOf(locale)]]);
    return rows[0]!.count;
  }
}

/** @param message What is wrong. @returns The refusal. */
const refusal = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);

/** @param rows Texts. @returns Them, by language. */
function byLocale<Row extends { locale: string }>(rows: readonly Row[]): Record<string, Row> {
  return Object.fromEntries(rows.map((row) => [row.locale, row]));
}

/**
 * List the texts that neither the theme nor the operators have in a language.
 *
 * @param content What the theme asks for.
 * @param own The texts of the operators.
 * @param locale The language.
 * @returns The names of the texts.
 */
function missingTexts(
  content: ThemeContent,
  own: readonly { name: string; locale: string }[],
  locale: string,
): string[] {
  if (translationFor(content.texts, locale)) return [];
  const written = new Set(
    own
      .filter((row) => row.locale === locale || row.locale === languageOf(locale))
      .map(({ name }) => name),
  );
  return Object.keys(content.texts.en).filter((name) => !written.has(name));
}

/** @param before A setup. @param after The next one. @returns One line per change. */
function describe(before: StoreSetup, after: StoreSetup): string[] {
  const text = (value: unknown) => JSON.stringify(value).slice(0, 200);
  return (Object.keys(after) as (keyof StoreSetup)[])
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => `${key}: ${text(before[key])} → ${text(after[key])}`);
}
