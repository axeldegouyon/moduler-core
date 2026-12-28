const MAX_PATH = 80;
/** Letters that do not split into a plain letter and its accent. */
const LETTERS: Readonly<Record<string, string>> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

/**
 * Turn a title into the last part of an address.
 *
 * @param title A title, for example `Où est ma commande ?`.
 * @returns It in plain letters, for example `ou-est-ma-commande`; empty when it has none.
 */
export function pathFromTitle(title: string): string {
  const path = title
    .toLowerCase()
    .replace(/[ßæœøłđðþı]/g, (letter) => LETTERS[letter]!)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/['’]/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (path.length <= MAX_PATH) return path;
  // Cut between two words, when there are two.
  return path
    .slice(0, MAX_PATH + 1)
    .replace(/-[^-]*$/, "")
    .slice(0, MAX_PATH);
}

/**
 * Tell whether something can be the last part of an address.
 *
 * @param path The text, for example `our-story`.
 * @returns True for one word, or several joined by hyphens, in small letters and digits.
 */
export function isPath(path: string): boolean {
  return path.length <= MAX_PATH && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(path);
}
