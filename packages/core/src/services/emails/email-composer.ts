import {
  EMAIL_MODELS,
  type EmailBlock,
  type EmailTemplate,
  type EmailValue,
  type StoreConfig,
  storeUrl,
  valuesOf,
} from "@modulerjs/config";
import type { EmailContent, EmailLayout } from "@modulerjs/config/email";
import { directionOf } from "@modulerjs/languages";
import {
  copiesFor,
  type CustomEmailCopies,
  type EmailCopy,
  PLACEHOLDER,
} from "@modulerjs/languages/emails";
import type { EmailWords } from "../../modules/emails/service";
import { mapText, parseText, plainText } from "./email-text";
import { plainLayout } from "./plain-layout";

/** How the store's emails look and what they say, before anyone changes them in the admin. */
export interface EmailOptions {
  /** The design, usually from the theme of the store. */
  layout?: EmailLayout;
  /** Default words of the store's own, by language. */
  copies?: CustomEmailCopies;
}

/** An email to write. */
export interface EmailRequest {
  template: EmailTemplate;
  locale: string;
  data: Readonly<Record<string, unknown>>;
}

/** An email, written. */
export interface ComposedEmail {
  subject: string;
  html: string;
  text: string;
  replyTo: string;
}

type Data = EmailRequest["data"];

interface Item {
  title: string;
  quantity: number;
}

interface Parcel {
  carrier?: string | null;
  number?: string | null;
  url?: string | null;
}

const DATE_STYLES: Readonly<Record<string, Intl.DateTimeFormatOptions>> = {
  date: { dateStyle: "long", timeZone: "UTC" },
  datetime: { dateStyle: "long", timeStyle: "short", timeZone: "UTC" },
};
const LINE_BREAKS = /\s+/g;

/** Writes the transactional emails, in the design of the store. */
export class EmailComposer {
  readonly #layout: EmailLayout;

  /** @param config The store config. @param options The design and the default words. */
  constructor(
    private readonly config: Pick<StoreConfig, "identity">,
    private readonly options: EmailOptions = {},
  ) {
    this.#layout = options.layout ?? plainLayout;
  }

  /**
   * Get the words of an email before an operator changes them.
   *
   * @param template The email.
   * @param locale The language.
   * @returns The words, as the editor shows them.
   */
  defaultWords(template: EmailTemplate, locale: string): EmailWords {
    const { subject, text, action } = copiesFor(locale, this.options.copies)[template] as EmailCopy;
    const { link } = EMAIL_MODELS[template];
    const usual = copiesFor(locale)[template] as EmailCopy;
    // The button carries what the reader must do, so an email never loses it.
    return { subject, body: text.join("\n\n"), action: link ? (action ?? usual.action!) : null };
  }

  /**
   * Write an email.
   *
   * @param request The email, its language and its values.
   * @param words What an operator wrote; the default words when they wrote nothing.
   * @returns The email.
   */
  compose({ template, locale, data }: EmailRequest, words?: EmailWords | null): ComposedEmail {
    const { identity } = this.config;
    const { subject, body, action } = words ?? this.defaultWords(template, locale);
    const { link, blocks = [], replyTo } = EMAIL_MODELS[template];
    const values = { store_name: identity.name, support_email: identity.supportEmail, ...data };
    const fill = fillerOf(template, values, locale);
    const buttonUrl = link && webAddress(data[link]);
    // The right to withdraw must be one click away from every email about an order.
    const withdrawalUrl = webAddress(data.withdrawal_url);
    const content: EmailContent = {
      template,
      locale,
      direction: directionOf(locale),
      // On one line: a line break of a visitor would start another header.
      subject: (fill(subject) ?? "").replace(LINE_BREAKS, " ").trim(),
      text: mapText(parseText(body), fill),
      button: buttonUrl && action ? { label: action, url: buttonUrl } : null,
      parcels: blocks.includes("trackings") ? parcelsOf(data) : [],
      items: blocks.flatMap((block) => itemsOf(block, data)),
      legalLinks: withdrawalUrl
        ? [
            {
              label: copiesFor(locale, this.options.copies).labels.withdraw,
              url: withdrawalUrl,
            },
          ]
        : [],
      store: {
        name: identity.name,
        url: storeUrl(this.config),
        company: identity.legalEntity.name,
        address: identity.legalEntity.address,
      },
    };
    const answerTo = replyTo && data[replyTo];
    return {
      subject: content.subject,
      html: this.#layout(content).toString(),
      text: plainVersion(content),
      replyTo: typeof answerTo === "string" && answerTo ? answerTo : identity.supportEmail,
    };
  }
}

/**
 * Prepare what puts the values of an email in its text.
 *
 * @param template The email.
 * @param data The values.
 * @param locale The language of the dates.
 * @returns It: given a text, the text with its values, or null when an optional one is missing.
 */
function fillerOf(template: EmailTemplate, data: Data, locale: string) {
  const known: Readonly<Record<string, EmailValue>> = valuesOf(template);
  return (text: string): string | null => {
    let isMissing = false;
    const filled = text.replace(PLACEHOLDER, (_all, name: string) => {
      const value = data[name];
      const { format, isOptional } = known[name] ?? {};
      if (value === null || value === undefined || value === "") {
        isMissing ||= Boolean(isOptional);
        return "";
      }
      if (!format) return String(value);
      const date = new Date(value as string | Date);
      return new Intl.DateTimeFormat(locale, DATE_STYLES[format]).format(date);
    });
    return isMissing ? null : filled;
  };
}

/** @param value An address. @returns It when it is on the web, whatever a supplier wrote. */
function webAddress(value: unknown): string | null {
  return typeof value === "string" && /^https?:\/\//i.test(value) ? value : null;
}

/** @param block A block of an email. @param data The values. @returns The items it shows. */
function itemsOf(block: EmailBlock, data: Data): Item[] {
  const items = block === "trackings" ? null : data[block];
  if (!Array.isArray(items)) return [];
  return (items as Item[]).map(({ title, quantity }) => ({ title, quantity }));
}

/** @param data The values of an email. @returns The parcels it shows. */
function parcelsOf({ trackings }: Data): { label: string; url: string | null }[] {
  if (!Array.isArray(trackings)) return [];
  return (trackings as Parcel[]).map(({ carrier, number, url }) => ({
    label: [carrier, number].filter(Boolean).join(": "),
    url: webAddress(url),
  }));
}

/** @param email An email. @returns It, for a mailbox that shows no HTML. */
function plainVersion(email: EmailContent): string {
  const line = ({ label, url }: { label: string; url: string | null }) =>
    url ? `${label}: ${url}` : label;
  return [
    ...plainText(email.text),
    ...email.parcels.map(line),
    email.items.map(({ title, quantity }) => `${quantity} × ${title}`).join("\n"),
    ...(email.button ? [line(email.button)] : []),
    ...email.legalLinks.map(line),
    email.store.name,
  ]
    .filter(Boolean)
    .join("\n\n");
}
