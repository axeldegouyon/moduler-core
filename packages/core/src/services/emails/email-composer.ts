import {
  EMAIL_MODELS,
  type EmailBlock,
  type EmailTemplate,
  type EmailValue,
  type StoreConfig,
  storeUrl,
  valuesOf,
} from "@moduler/config";
import type { EmailContent, EmailLayout } from "@moduler/config/email";
import { directionOf } from "@moduler/languages";
import { copiesFor, type EmailCopy, PLACEHOLDER } from "@moduler/languages/emails";
import type { EmailWords } from "../../modules/emails/service";
import { mapText, parseText, plainText } from "./email-text";

/** An email to write. */
interface EmailRequest {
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

/** A day is a text without a time, so it must not move with a time zone. */
const DAY: Intl.DateTimeFormatOptions = { dateStyle: "long", timeZone: "UTC" };
/** The reader may live elsewhere, so a time says its zone. */
const DAY_AND_TIME: Intl.DateTimeFormatOptions = {
  ...{ year: "numeric", month: "long", day: "numeric" },
  ...{ hour: "numeric", minute: "2-digit", timeZoneName: "short" },
};
const LINE_BREAKS = /\s+/g;

/** Writes the transactional emails, in the design of the store. */
export class EmailComposer {
  /** @param config The store config. @param layout The design, which the theme gives. */
  constructor(
    private readonly config: Pick<StoreConfig, "identity">,
    private readonly layout: EmailLayout,
  ) {}

  /**
   * Get the words of an email before an operator changes them.
   *
   * @param template The email.
   * @param locale The language.
   * @returns The words, as the editor shows them.
   */
  defaultWords(template: EmailTemplate, locale: string): EmailWords {
    const { subject, text, action } = copiesFor(locale)[template] as EmailCopy;
    const { link } = EMAIL_MODELS[template];
    return { subject, body: text.join("\n\n"), action: link ? action! : null };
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
    const fill = fillerOf(template, values, locale, identity.timeZone);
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
              label: copiesFor(locale).labels.withdraw,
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
      html: this.layout(content).toString(),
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
 * @param timeZone Where the store is.
 * @returns It: given a text, the text with its values, or null when an optional one is missing.
 */
function fillerOf(template: EmailTemplate, data: Data, locale: string, timeZone: string) {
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
      const style = format === "date" ? DAY : { ...DAY_AND_TIME, timeZone };
      return new Intl.DateTimeFormat(locale, style).format(date);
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
