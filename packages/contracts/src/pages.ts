import { type ActiveModule, isFeature } from "./modules.js";
import { SETTINGS } from "./settings/index.js";

export { isPath, pathFromTitle } from "./path.js";

/** The pages that the law or the store needs. One page answers to each role. */
export const PAGE_ROLES = [
  "terms",
  "privacy",
  "shipping",
  "returns",
  "legal-notice",
  "contact",
  "cookies",
] as const;
export type PageRole = (typeof PAGE_ROLES)[number];

/** The settings that a page may show: what the store promises, and who it is. */
const SECTIONS = new Set(["identity", "returns", "links", "lifecycle", "consent", "retention"]);

/** What a page also shows, although it is not a setting: how long a session lasts. */
const SESSIONS = ["security.customerSessionDays"];

/** The settings of the core that a page may show: those that are one text or one number. */
const PAGE_SETTINGS: ReadonlySet<string> = new Set([
  ...SETTINGS.filter(
    ({ key, type }) => SECTIONS.has(key.split(".")[0]!) && ["text", "number"].includes(type),
  ).map(({ key }) => key),
  ...SESSIONS,
]);

/**
 * Read what a page shows for a name between braces.
 *
 * @param config The store. What a module lets everyone read is there while it is on.
 * @param name The path of a setting, such as `returns.windowDays`, or the name of a feature and
 *   one of its settings, such as `subscriptions.noticeDays`.
 * @returns Its value, null when the store has none, or undefined when a page cannot show it.
 */
export function pageValue(
  config: { modules: readonly ActiveModule[] },
  name: string,
): string | number | null | undefined {
  const isCore = PAGE_SETTINGS.has(name);
  const [feature = "", key = ""] = name.split(".");
  const own = isCore
    ? null
    : config.modules.find((one) => isFeature(one) && one.name === feature)?.browserSettings;
  if (!isCore && !(own && Object.hasOwn(own, key) && name === `${feature}.${key}`)) return;
  const value = isCore
    ? name.split(".").reduce<unknown>((part, step) => (part as Values | undefined)?.[step], config)
    : own![key];
  return typeof value === "string" || typeof value === "number" ? value : null;
}
type Values = Readonly<Record<string, unknown>>;

/** Anything between double braces, so that a mistake in a name is found too. */
const BRACES = /\{\{([^{}]*)\}\}/g;
/** Products in the text of a page, alone on their line: `{{products:lamps}}`. */
const PRODUCTS = /^[ \t]*\{\{\s*products:\s*([\w-]+)\s*\}\}[ \t]*$/gm;
/** A picture of the media library in the text of a page: `media:media_01…`. */
const MEDIA_MARK = /\(media:([A-Za-z0-9_-]{1,64})/g;

/**
 * Write the settings that a text names, such as `{{returns.windowDays}}`.
 *
 * @param text The text of a page.
 * @param valueOf Writes a setting, from its path.
 * @returns The text with the values.
 */
export function fillPageSettings(text: string, valueOf: (key: string) => string): string {
  return text.replace(BRACES, (_mark, key: string) => valueOf(key.trim()));
}

/** A part of a page: a text, or the products of a category. */
export type PagePart = { text: string } | { category: string };

/**
 * Split a text where it shows products.
 *
 * @param text The text of a page.
 * @returns Its parts, in order. The category is a handle.
 */
export function partsOfPage(text: string): PagePart[] {
  // The pattern has one group, so the texts and the handles alternate.
  return text
    .split(PRODUCTS)
    .map((part, index) => (index % 2 === 0 ? { text: part } : { category: part }))
    .filter((part) => "category" in part || part.text.trim() !== "");
}

/**
 * Find what a text names between braces and that a page cannot show.
 *
 * @param text The text of a page.
 * @param config The store.
 * @returns Each name once.
 */
export function unknownPageSettings(
  text: string,
  config: { modules: readonly ActiveModule[] },
): string[] {
  const keys = [...text.replace(PRODUCTS, "").matchAll(BRACES)].map((match) => match[1]!.trim());
  return [...new Set(keys)].filter((key) => pageValue(config, key) === undefined);
}

/** @param text The text of a page. @returns The ids of the pictures it shows. */
export function mediaInPage(text: string): string[] {
  return [...new Set([...text.matchAll(MEDIA_MARK)].map((match) => match[1]!))];
}
