import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  editedLocales,
  isPath,
  pathFromTitle,
  type StoreConfig,
  translationFor,
} from "@moduler/config";
import { languageOf } from "@moduler/languages";
import type CatalogTextsModuleService from "../../modules/catalog-texts/service";
import type { CatalogKind, CatalogText, TextWanted } from "../../modules/catalog-texts/service";
import type PagesModuleService from "../../modules/pages/service";
import type RedirectsModuleService from "../../modules/redirects/service";
import type { LocalPath, PathKind } from "../../modules/redirects/service";

/** What Medusa calls the products and the categories, and those that a visitor can open. */
const ENTITIES = {
  PRODUCT: { entity: "product", title: "title", visible: { status: "published" } },
  CATEGORY: {
    entity: "product_category",
    title: "name",
    visible: { is_active: true, is_internal: false },
  },
} as const;
const BATCH = 500;

/** A product or a category, with what its address can be made from. */
interface NamedRecord {
  id: string;
  handle: string;
}

/**
 * What an operator or a file writes of a product or a category in one language. An empty path is
 * made from the name, and null keeps the one there is.
 */
export type CatalogTextInput = Omit<CatalogText, "path"> & { path: string | null };

/** Where an address leads. */
export interface Located {
  id: string;
  /** The language in which the address is, or was, the one of the record. */
  locale: string;
}

interface Dependencies {
  container: MedusaContainer;
  texts: CatalogTextsModuleService;
  redirects: RedirectsModuleService;
  pages: Pick<PagesModuleService, "listPages" | "listPageTexts">;
  config: Pick<StoreConfig, "locales" | "preparing" | "defaultLocale">;
}

/** Gives an address in each language to the products and the categories, and finds what has one. */
export class Addresses {
  /** @param deps The services it relies on, and the languages of the store. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Give a first address to what a visitor can open and that has none in a language: from its
   * translated name, or from its handle in the main language. A draft waits, because its name can
   * still change.
   *
   * @param kind Products or categories.
   * @param ids Their ids; all of them by default.
   */
  async complete(kind: CatalogKind, ids?: string[]): Promise<void> {
    const locales = this.ownLocales();
    for (let skip = 0; ; skip += BATCH) {
      const { data } = await this.query().graph({
        entity: ENTITIES[kind].entity,
        fields: ["id", "handle"],
        filters: { ...ENTITIES[kind].visible, ...(ids && { id: ids }) } as never,
        pagination: { take: BATCH, skip, order: { id: "ASC" } },
      });
      const rows = data as unknown as NamedRecord[];
      const known = await this.deps.texts.read(
        kind,
        rows.map(({ id }) => id),
      );
      const missing = rows.filter(({ id }) => locales.some((locale) => !known[id]?.[locale]));
      const names = await this.namesOf(kind, missing);
      await this.deps.texts.complete(
        kind,
        missing.flatMap((row) => locales.map((locale) => this.madeFor(row, names, locale))),
      );
      if (rows.length < BATCH) return;
    }
  }

  /**
   * Write the addresses of a product or a category, and what search engines show. Its old
   * addresses lead to the new ones.
   *
   * @param kind Which of them it is.
   * @param id Its id.
   * @param texts What it has, by language. The languages that are not there stay as they are.
   * @throws {MedusaError} If it does not exist, or an address is wrong or taken.
   */
  async save(
    kind: CatalogKind,
    id: string,
    texts: Readonly<Record<string, CatalogTextInput>>,
  ): Promise<void> {
    const { texts: store, redirects } = this.deps;
    const unknown = Object.keys(texts).filter(
      (one) => !editedLocales(this.deps.config).includes(one),
    );
    if (unknown.length > 0) throw refusal(`The store has no language ${unknown.join(", ")}`);
    const { data } = await this.query().graph({
      entity: ENTITIES[kind].entity,
      fields: ["id", "handle"],
      filters: { id },
    });
    const [row] = data as unknown as NamedRecord[];
    if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Unknown product or category");
    const names = await this.namesOf(kind, [row]);
    const before = (await store.read(kind, [id]))[id] ?? {};
    const own = this.ownLocales();
    const chosen: Record<string, CatalogText | null> = {};
    const made: TextWanted[] = [];
    for (const [locale, { path: given, ...seo }] of Object.entries(texts)) {
      const language = languageOf(locale);
      const isShared = !own.includes(locale);
      // A country uses the texts of its language, so it needs none of its own.
      if (isShared && !given && !seo.seo_title && !seo.seo_description) {
        chosen[locale] = null;
        continue;
      }
      const path =
        given ||
        (given === null && before[locale]?.path) ||
        (isShared && (texts[language]?.path || before[language]?.path));
      if (!path) made.push({ ...this.madeFor(row, names, locale), ...seo });
      else if (isPath(path)) chosen[locale] = { ...seo, path };
      else {
        throw refusal(
          `"${path}" (${locale}) cannot be an address: use small letters, digits and hyphens`,
        );
      }
    }
    await store.save(kind, id, chosen, made);
    const after = (await store.read(kind, [id]))[id] ?? {};
    const left = Object.entries(before).flatMap(([locale, { path }]): LocalPath[] =>
      after[locale]?.path === path ? [] : [{ locale, path }],
    );
    await redirects.remember(kind, id, left);
  }

  /**
   * Get where products or categories are, in each language that visitors can read.
   *
   * @param kind Which of them they are.
   * @param rows The records.
   * @param isWithDeleted Whether some of them may be deleted.
   * @returns The paths by record, then by language.
   */
  async pathsOf(
    kind: CatalogKind,
    rows: readonly NamedRecord[],
    isWithDeleted = false,
  ): Promise<Record<string, Record<string, string>>> {
    const known = await this.deps.texts.read(
      kind,
      rows.map(({ id }) => id),
      isWithDeleted,
    );
    const { locales } = this.deps.config;
    return Object.fromEntries(
      rows.map(({ id, handle }) => [
        id,
        Object.fromEntries(
          // The handle stands for an address during the moment that follows a creation.
          locales.map((locale) => [
            locale,
            translationFor(known[id] ?? {}, locale)?.path ?? handle,
          ]),
        ),
      ]),
    );
  }

  /**
   * List every address of products or categories, even deleted ones, with the old addresses.
   *
   * @param kind Which of them they are.
   * @param rows The records.
   * @returns Their paths with their language, by record.
   */
  async everyPathOf(
    kind: CatalogKind,
    rows: readonly NamedRecord[],
  ): Promise<Record<string, LocalPath[]>> {
    const current = await this.pathsOf(kind, rows, true);
    const old = await this.deps.redirects.listPathRecords({
      kind,
      entity_id: rows.map(({ id }) => id),
    });
    return Object.fromEntries(
      rows.map(({ id }) => [
        id,
        [
          ...Object.entries(current[id]!).map(([locale, path]) => ({ locale, path })),
          ...old.flatMap(({ entity_id, locale, path }) =>
            entity_id === id ? [{ locale, path }] : [],
          ),
        ],
      ]),
    );
  }

  /**
   * Find what an address leads to, among what visitors can open.
   *
   * @param kind A product, a category or a page.
   * @param path The last part of the address.
   * @param locale The language of the address.
   * @returns What has this path in this language, else what had it, else what has or had it in
   *   another language; null when nothing does.
   */
  async locate(kind: PathKind, path: string, locale: string): Promise<Located | null> {
    const { texts, redirects, pages, config } = this.deps;
    const current =
      kind === "PAGE"
        ? (await pages.listPageTexts({ path }, { select: ["page_id", "locale"] })).map((row) => ({
            id: row.page_id,
            locale: row.locale,
          }))
        : await texts.find(kind, path);
    const old = await redirects.find(kind, path);
    const rankOf = (own: string, isOld: boolean) =>
      (own === locale ? 0 : languageOf(own) === languageOf(locale) ? 1 : 4) + (isOld ? 2 : 0);
    const found = [
      ...current.map((row) => ({ ...row, rank: rankOf(row.locale, false) })),
      ...old.map((row) => ({ ...row, rank: rankOf(row.locale, true) })),
    ]
      .filter((row) => row.rank < 4 || config.locales.includes(row.locale))
      .sort((a, b) => a.rank - b.rank);
    const visible = await this.visible(
      kind,
      found.map(({ id }) => id),
    );
    const first = found.find(({ id }) => visible.has(id));
    if (first) return { id: first.id, locale: first.rank < 4 ? locale : first.locale };
    return kind === "PAGE" ? null : this.byHandle(kind, path, locale);
  }

  /**
   * Forget the addresses of what no longer exists.
   *
   * @param kind What it was.
   * @param ids The records.
   */
  async forget(kind: CatalogKind, ids: string[]): Promise<void> {
    await this.deps.redirects.forget(kind, ids);
    await this.deps.texts.forget(kind, ids);
  }

  /** @returns What was just created, whose address is still its handle. */
  private async byHandle(
    kind: CatalogKind,
    handle: string,
    locale: string,
  ): Promise<Located | null> {
    const { data } = await this.query().graph({
      entity: ENTITIES[kind].entity,
      fields: ["id"],
      filters: { handle, ...ENTITIES[kind].visible } as never,
    });
    const [row] = data as unknown as { id: string }[];
    return row ? { id: row.id, locale } : null;
  }

  /** @returns Those of these records that a visitor can open. */
  private async visible(kind: PathKind, ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    if (kind === "PAGE") {
      const published = await this.deps.pages.listPages(
        { id: ids, status: "PUBLISHED" },
        { select: ["id"] },
      );
      return new Set(published.map(({ id }) => id));
    }
    const { data } = await this.query().graph({
      entity: ENTITIES[kind].entity,
      fields: ["id"],
      filters: { id: ids, ...ENTITIES[kind].visible } as never,
    });
    return new Set((data as unknown as { id: string }[]).map(({ id }) => id));
  }

  /** @returns The languages that need texts of their own: `fr-BE` uses those of `fr`. */
  private ownLocales(): string[] {
    const locales = editedLocales(this.deps.config);
    return locales.filter((locale) => {
      const language = languageOf(locale);
      return language === locale || !locales.includes(language);
    });
  }

  /** @returns The translated names of records, by record and language. */
  private async namesOf(
    kind: CatalogKind,
    rows: readonly NamedRecord[],
  ): Promise<ReadonlyMap<string, Record<string, string>>> {
    const names = new Map<string, Record<string, string>>();
    if (rows.length === 0) return names;
    const found = await this.deps.container
      .resolve(Modules.TRANSLATION)
      .listTranslations({ reference_id: rows.map(({ id }) => id) });
    for (const { reference_id, locale_code, translations } of found) {
      const name = (translations as Record<string, unknown>)[ENTITIES[kind].title];
      if (typeof name !== "string") continue;
      names.set(reference_id, { ...names.get(reference_id), [locale_code]: name });
    }
    return names;
  }

  /** @returns What a record gets by itself in a language. */
  private madeFor(
    { id, handle }: NamedRecord,
    names: ReadonlyMap<string, Record<string, string>>,
    locale: string,
  ): TextWanted {
    const isMain = locale === this.deps.config.defaultLocale;
    const name = isMain ? undefined : translationFor(names.get(id) ?? {}, locale);
    const path =
      pathFromTitle(name ?? "") ||
      (isPath(handle) ? handle : pathFromTitle(handle)) ||
      pathFromTitle(id);
    return { id, locale, path, seo_title: null, seo_description: null };
  }

  private query() {
    return this.deps.container.resolve(ContainerRegistrationKeys.QUERY);
  }
}

/** @param message What is wrong. @returns The refusal. */
const refusal = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);
