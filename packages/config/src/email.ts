/**
 * The design of the emails: what a theme receives and what it returns. It holds nothing of React
 * or Next, because the backend writes the emails.
 */
import type { EmailTemplate } from "./emails.js";

/** HTML that is safe to show. Only `html` and what is built on it make some. */
export class Html {
  /** @param text The HTML. */
  constructor(private readonly text: string) {}

  /** @returns The HTML. */
  toString(): string {
    return this.text;
  }
}

type Fragment = Html | string | number | null | undefined | false | readonly Fragment[];

/** @param value A text. @returns It, safe inside HTML and inside an attribute between quotes. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Write HTML. Every text put in it is escaped, except the HTML that `html` made; a list is
 * joined, and `null`, `undefined` and `false` show nothing. Put attributes between double quotes.
 *
 * @returns The HTML.
 */
export function html(parts: TemplateStringsArray, ...fragments: Fragment[]): Html {
  return new Html(parts.reduce((text, part, index) => text + write(fragments[index - 1]) + part));
}

/** @param fragment What was put in a template. @returns Its HTML. */
function write(fragment: Fragment): string {
  if (fragment === null || fragment === undefined || fragment === false) return "";
  if (Array.isArray(fragment)) return fragment.map(write).join("");
  return fragment instanceof Html ? fragment.toString() : escapeHtml(String(fragment));
}

/** A part of a line: plain text, or text with a mark. */
export type EmailInline =
  | string
  | { type: "strong" | "emphasis"; content: readonly EmailInline[] }
  | { type: "link"; url: string; content: readonly EmailInline[] };

/** A part of what the store wrote. A line break in a text is one in the email. */
export type EmailText =
  | { type: "paragraph"; content: readonly EmailInline[] }
  | { type: "list"; isOrdered: boolean; items: readonly (readonly EmailInline[])[] };

/** A link that is safe to click: a web address. */
export interface EmailLink {
  label: string;
  url: string;
}

/** Everything an email shows. A design must show all of it, in the order it likes. */
export interface EmailContent {
  /** Which email it is, for a theme that has several designs. */
  template: EmailTemplate;
  locale: string;
  direction: "ltr" | "rtl";
  subject: string;
  /** What the store wrote. */
  text: readonly EmailText[];
  /** The main action, for the emails that have one. */
  button: EmailLink | null;
  /** The parcels: the carrier and the number, with the address that follows it if there is one. */
  parcels: readonly { label: string; url: string | null }[];
  items: readonly { title: string; quantity: number }[];
  /** What the law wants in the email, such as the way to withdraw from the contract. */
  legalLinks: readonly EmailLink[];
  store: { name: string; url: string; company: string; address: string };
}

/** The design of every email of a store. */
export type EmailLayout = (email: EmailContent) => Html;

/** The inline styles of what the store wrote. Many mailboxes read no others. */
export interface EmailTextStyles {
  paragraph?: string;
  list?: string;
  link?: string;
}

/**
 * Write what the store wrote.
 *
 * @param text The paragraphs and the lists.
 * @param styles Their inline styles.
 * @returns The HTML.
 */
export function renderText(text: readonly EmailText[], styles: EmailTextStyles = {}): Html {
  const inline = (parts: readonly EmailInline[]): Html[] =>
    parts.map((part) => {
      if (typeof part === "string") return withBreaks(part);
      const content = inline(part.content);
      if (part.type === "link") {
        return html`<a href="${part.url}" style="${styles.link}">${content}</a>`;
      }
      return part.type === "strong" ? html`<strong>${content}</strong>` : html`<em>${content}</em>`;
    });
  return html`${text.map((part) => {
    if (part.type === "paragraph") {
      return html`<p style="${styles.paragraph}">${inline(part.content)}</p>`;
    }
    const items = part.items.map((item) => html`<li>${inline(item)}</li>`);
    return part.isOrdered
      ? html`<ol style="${styles.list}">
          ${items}
        </ol>`
      : html`<ul style="${styles.list}">
          ${items}
        </ul>`;
  })}`;
}

/** @param text A text. @returns It, with its line breaks. */
function withBreaks(text: string): Html {
  return html`${text.split(/\r?\n/).map((line, index) => (index ? html`<br />${line}` : line))}`;
}
