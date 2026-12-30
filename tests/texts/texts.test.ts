import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  describeFields,
  type EmailModel,
  type ModuleDefinition,
  PAGE_ROLES,
  SETTINGS,
  unknownPageSettings,
} from "@moduler/contracts";
import { describe, expect, it } from "vitest";
import { EmailCatalog, MODELS } from "../../packages/core/src/emails/catalog.js";
import { EMAILS, SAMPLE_PAGES } from "../../packages/core/src/i18n/index.js";
import { sampleConfig } from "../contracts/index.js";

const PACKAGES = join(import.meta.dirname, "../../packages");
/** The languages that an official package speaks. */
const LANGUAGES = ["en", "fr", "es", "de"];
const VALUE = /\{(\w+)\}/g;
/** The setting of the store that a page writes. */
const PAGE_SETTING = /\{\{.*?\}\}/g;

type Texts = Readonly<Record<string, unknown>>;
type ByLanguage = Readonly<Record<string, Texts>>;

/** @param path A file of a package. @returns What it exports. */
const read = async (path: string) =>
  (await import(pathToFileURL(path).href)) as Record<string, unknown>;

/** @param text A value. @returns Whether it has a form for each number, instead of one text. */
const isPlural = (text: unknown): text is Record<string, string> =>
  typeof text === "object" && text !== null && "by" in text && "other" in text;

/**
 * List the texts of a language, whatever holds them: a list of texts, an email or a page.
 *
 * @param value What holds them.
 * @param where Where it is.
 * @returns Each text, by where it is.
 */
function textsIn(value: unknown, where = ""): [string, string | Record<string, string>][] {
  if (typeof value === "string" || isPlural(value)) return [[where, value]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, one]) => textsIn(one, `${where}/${key}`));
}

/** @param text A text. @returns The values that it shows. */
const valuesIn = (text: string) => text.match(VALUE) ?? [];
/** @param text A text. @returns Its forms. */
const formsOf = (text: string | Record<string, string>): string[] =>
  typeof text === "string"
    ? [text]
    : Object.entries(text).flatMap(([form, words]) => (form === "by" ? [] : [words]));

const packages = readdirSync(PACKAGES).filter((name) =>
  existsSync(join(PACKAGES, name, "src/i18n/index.ts")),
);
const owners = await Promise.all(
  packages.map(async (name) => {
    const all = await read(join(PACKAGES, name, "src/i18n/index.ts"));
    const lists = Object.entries(all).filter(
      ([, list]) => typeof list === "object" && list !== null && "en" in list,
    ) as [string, ByLanguage][];
    return { name, lists };
  }),
);
const definitions = await Promise.all(
  packages
    .filter((name) => name.startsWith("module-"))
    .map(async (name) => {
      const { default: definition } = await read(join(PACKAGES, name, "src/index.ts"));
      const { lists } = owners.find((owner) => owner.name === name)!;
      const admin = lists.find(([list]) => list === "ADMIN")?.[1].en ?? {};
      return { name, definition: definition as ModuleDefinition, admin };
    }),
);

const coreAdmin = owners.find(({ name }) => name === "admin")!.lists[0]![1].en!;

describe.each(owners)("the texts of $name", ({ lists }) => {
  it.each(lists)("%s: every language has the texts and the values of English", (_name, list) => {
    expect(Object.keys(list).sort()).toEqual([...LANGUAGES].sort());
    const english = new Map(textsIn(list.en));
    for (const language of LANGUAGES) {
      const texts = textsIn(list[language]);
      expect(texts.map(([where]) => where).sort(), language).toEqual([...english.keys()].sort());
      for (const [where, text] of texts) {
        const wanted = new Set(formsOf(english.get(where)!).flatMap(valuesIn));
        const forms = formsOf(text);
        const place = `${language}${where}`;
        expect(new Set(forms.flatMap(valuesIn)), place).toEqual(wanted);
        for (const form of forms) expect(form.trim(), place).toBe(form);
      }
    }
  });

  it.each(lists)("%s: a plural has a form for every number", (_name, list) => {
    for (const language of LANGUAGES) {
      const rules = new Intl.PluralRules(language);
      const needed = new Set(Array.from({ length: 200 }, (_, count) => rules.select(count)));
      for (const [where, text] of textsIn(list[language])) {
        if (typeof text === "string") continue;
        expect(Object.keys(text), where).toEqual(expect.arrayContaining([...needed]));
      }
    }
  });
});

describe("the names of the settings", () => {
  const named = (texts: Texts, start: string) =>
    Object.keys(texts).filter((key) => key.startsWith(start));

  it("are those of the core, no more and no less", () => {
    const keys = SETTINGS.map(({ key }) => `setting.${key}`);
    const groups = SETTINGS.map(({ key }) => `settingGroup.${key.split(".")[0]}`);
    expect(named(coreAdmin, "setting.").sort()).toEqual(keys.sort());
    expect(named(coreAdmin, "settingGroup.").sort()).toEqual([...new Set(groups)].sort());
  });

  it.each(definitions)("are those of $name, no more and no less", ({ definition, admin: own }) => {
    const { settings, secrets = [], optionalSecrets = [] } = definition;
    const fields = describeFields(settings).map(({ key }) => key);
    const keys = [...fields, ...secrets, ...optionalSecrets].map((key) => `setting.${key}`);
    expect(named(own, "setting.").sort()).toEqual(keys.sort());
  });
});

interface Words {
  subject: string;
  text: string[];
  action?: string;
}

/** The emails of the core, then those of each module, with the admin texts that name them. */
const emails = [
  { name: "core", models: MODELS as Record<string, EmailModel>, words: EMAILS, own: {} as Texts },
  ...(await Promise.all(
    definitions
      .filter(({ name }) => existsSync(join(PACKAGES, name, "src/emails.ts")))
      .map(async ({ name, admin: own }) => {
        const { MODELS: models } = await read(join(PACKAGES, name, "src/emails.ts"));
        const { lists } = owners.find((owner) => owner.name === name)!;
        const words = lists.find(([list]) => list === "EMAILS")![1];
        return { name, models: models as Record<string, EmailModel>, words, own };
      }),
  )),
].flatMap(({ name, models, words, own }) => {
  const catalog = new EmailCatalog([{ models, words: words as never }]);
  return Object.entries(models).map(([template, model]) => ({
    ...{ name, template, model, values: catalog.values(template) },
    ...{ words: (words as ByLanguage).en![template] as Words, admin: { ...coreAdmin, ...own } },
  }));
});

describe.each(emails)(
  "the email $template of $name",
  ({ template, model, values, words, admin }) => {
    it("has a name in the admin, with its group and its values", () => {
      const names = Object.keys(values).map((name) => `emailValue.${name}`);
      const wanted = [`email.${template}`, `emailGroup.${model.group}`, ...names];
      expect(wanted.filter((key) => !(key in admin))).toEqual([]);
    });

    it("says only what is known, and all that it must", () => {
      const inside = (text: string) => [...text.matchAll(VALUE)].map(([, name]) => name!);
      const shown = inside(words.text.join(" "));
      expect(Object.keys(values)).toEqual(
        expect.arrayContaining([...shown, ...inside(words.subject)]),
      );
      const essential = Object.keys(values).filter((name) => values[name]!.isEssential);
      expect(shown).toEqual(expect.arrayContaining(essential));
      // A subject never holds what can be missing.
      expect(inside(words.subject).filter((name) => values[name]!.isOptional)).toEqual([]);
      expect(Boolean(words.action)).toBe(Boolean(model.link));
    });
  },
);

describe.each(LANGUAGES)("the sample pages in %s", (language) => {
  const pages: Texts = SAMPLE_PAGES[language as "en"];
  const contentOf = (page: unknown) => (page as { content: string }).content;

  it("are there for each use, with the settings of the English ones", () => {
    expect(Object.keys(pages)).toEqual(expect.arrayContaining([...PAGE_ROLES, "about"]));
    for (const [name, page] of Object.entries(pages)) {
      const settings = [...contentOf(page).matchAll(PAGE_SETTING)].map(([all]) => all).sort();
      const english = contentOf(SAMPLE_PAGES.en[name as "about"]);
      const wanted = [...english.matchAll(PAGE_SETTING)].map(([all]) => all).sort();
      expect(settings, name).toEqual(wanted);
      expect(unknownPageSettings(contentOf(page), sampleConfig()), name).toEqual([]);
    }
  });
});
