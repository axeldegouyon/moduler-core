import { randomBytes } from "node:crypto";

/** Crockford's letters: none is mistaken for another. */
const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz";

/** What a kind of record is called at the start of its id. */
export type IdPrefix =
  | "aff"
  | "addr"
  | "audit"
  | "auth"
  | "brow"
  | "cart"
  | "cat"
  | "change"
  | "claim"
  | "code"
  | "comm"
  | "consent"
  | "cus"
  | "disc"
  | "disp"
  | "email"
  | "evdel"
  | "inv"
  | "item"
  | "line"
  | "list"
  | "loc"
  | "maker"
  | "media"
  | "method"
  | "notice"
  | "oper"
  | "opt"
  | "optval"
  | "order"
  | "page"
  | "pay"
  | "payout"
  | "privacy"
  | "prod"
  | "promo"
  | "rate"
  | "ref"
  | "renewal"
  | "ret"
  | "review"
  | "ship"
  | "stage"
  | "subs"
  | "sup"
  | "suporder"
  | "suprod"
  | "target"
  | "var"
  | "wdraw"
  | "whend";

/**
 * Make the id of a new record: what it is, then a time and 80 random bits. Ids made one after the
 * other are next to each other in the indexes, which keeps them small.
 *
 * @param prefix What it is.
 * @returns The id, such as `order_01jgb2k3m4n5p6q7r8s9t0v1w2`.
 */
export function newId(prefix: IdPrefix): string {
  let time = Date.now();
  let start = "";
  for (let index = 0; index < 10; index++) {
    start = LETTERS[time % 32]! + start;
    time = Math.floor(time / 32);
  }
  const end = Array.from(randomBytes(16), (byte) => LETTERS[byte % 32]).join("");
  return `${prefix}_${start}${end}`;
}
