import type { ByLanguage } from "./text.js";

/** A list shown under the text of an email. */
export type EmailBlock = "items" | "trackings" | "withdrawn_items";

/** Something the text of an email can show, written `{name}`. */
export interface EmailValue {
  /** Shown in the previews. */
  sample: string | number;
  /** Written as a date, or as a date and a time, in the language of the reader. */
  format?: "date" | "datetime";
  /** It can be missing. The paragraph that holds it is then left out. */
  isOptional?: true;
  /** The text must show it: without it, the email is of no use or does not follow the law. */
  isEssential?: true;
}

/** What an email needs besides its words. */
export interface EmailModel {
  /** Who it is for, or what it is about: `orders`, `accounts`, `operators`, or a module. */
  group: string;
  /** Property that holds the address of the button. Without it, the email has no button. */
  link?: string;
  /** The parts shown under the text. */
  blocks?: readonly EmailBlock[];
  /** Property that holds the address to answer to; the store by default. */
  replyTo?: string;
  /** What its text can show, besides `SHARED_VALUES`. */
  values: Readonly<Record<string, EmailValue>>;
}

/**
 * The words of an email. `{name}` shows one of its values, which its model lists. A paragraph
 * that lacks a value is left out.
 */
export interface EmailCopy {
  subject: string;
  /** Its paragraphs: plain text, with `**bold**`, `*italic*`, `[links](https://…)` and lists. */
  text: readonly string[];
  /** Label of the button, for an email with a link. */
  action?: string;
}

/** Transactional emails, by name, with the words that an operator starts from. */
export interface EmailSet<Name extends string = string> {
  models: Readonly<Record<Name, EmailModel>>;
  words: ByLanguage<Readonly<Record<Name, EmailCopy>>>;
}
