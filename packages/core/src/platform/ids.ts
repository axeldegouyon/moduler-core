import { randomBytes } from "node:crypto";

/** Crockford's letters: none is mistaken for another. */
const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz";

/**
 * Make the id of a new record: what it is, then a time and 80 random bits. Ids made one after the
 * other are next to each other in the indexes, which keeps them small.
 *
 * @param prefix What a record of this kind is called at the start of its id.
 * @returns The id, such as `order_01jgb2k3m4n5p6q7r8s9t0v1w2`.
 */
export function newId(prefix: string): string {
  let time = Date.now();
  let start = "";
  for (let index = 0; index < 10; index++) {
    start = LETTERS[time % 32]! + start;
    time = Math.floor(time / 32);
  }
  const end = Array.from(randomBytes(16), (byte) => LETTERS[byte % 32]).join("");
  return `${prefix}_${start}${end}`;
}
