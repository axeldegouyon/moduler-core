import { randomUUID } from "node:crypto";
import { editedLocales, findModule, type StoreConfig, storeUrl } from "@moduler/contracts";
import type { Db } from "../platform/database.js";
import type { EmailCatalog, EmailTemplate } from "./catalog.js";
import type { EmailKey, EmailTexts, EmailWords } from "./words.js";
import type { Emails } from "./service.js";
import type { ComposedEmail, EmailComposer } from "./composer.js";
import { invalid, notAllowed } from "../platform/errors.js";

/** Anything between braces, so that a value with a mistake in its name is found too. */
const BRACES = /\{([^{}]*)\}/g;

interface Dependencies {
  db: Db;
  store: EmailTexts;
  catalog: EmailCatalog;
  composer: EmailComposer;
  emails: Pick<Emails, "send">;
  config: Pick<StoreConfig, "identity" | "locales" | "preparing" | "modules">;
}

/** An email of the list. */
interface EmailSummary {
  template: EmailTemplate;
  /** Who it is for, or the module that sends it. */
  group: string;
  subject: string;
  /** The languages an operator changed. */
  changed: string[];
}

/** An email, with what its editor needs. */
export interface EmailForm {
  template: EmailTemplate;
  hasButton: boolean;
  values: { name: string; isOptional: boolean; isEssential: boolean }[];
  /** By language. */
  texts: Record<string, EmailWords & { default: EmailWords; updated_at: string | null }>;
}

/** Changes the words of the emails, and shows the result. */
export class EmailDesk {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns Every email, with its subject in the first language of the store. */
  async list(): Promise<EmailSummary[]> {
    const { store, composer, catalog, config } = this.deps;
    const locale = config.locales[0]!;
    const rows = await store.list();
    return catalog.names.map((template) => {
      const changed = rows.filter((row) => row.template === template);
      const own = changed.find((row) => row.locale === locale);
      return {
        template,
        group: catalog.model(template).group,
        subject: (own ?? composer.defaultWords(template, locale)).subject,
        changed: changed.map((row) => row.locale).sort(),
      };
    });
  }

  /** @param template An email. @returns Its words in every language of the store. */
  async read(template: EmailTemplate): Promise<EmailForm> {
    const { store, composer, catalog, config } = this.deps;
    const rows = await store.list(template);
    return {
      template,
      hasButton: Boolean(catalog.model(template).link),
      values: Object.entries(catalog.values(template)).map(
        ([name, { isOptional, isEssential }]) => ({
          name,
          isOptional: Boolean(isOptional),
          isEssential: Boolean(isEssential),
        }),
      ),
      texts: Object.fromEntries(
        editedLocales(config).map((locale) => {
          const usual = composer.defaultWords(template, locale);
          const own = rows.find((row) => row.locale === locale);
          const { subject, body, action } = own ?? usual;
          const updated_at = own?.updated_at.toISOString() ?? null;
          return [locale, { subject, body, action, default: usual, updated_at }];
        }),
      ),
    };
  }

  /**
   * Keep new words for an email. The next ones that leave use them.
   *
   * @param key The email and its language.
   * @param words The words.
   * @param operatorId Who writes them.
   * @param openedAt When the words that the operator opened were saved; null for the default ones.
   * @throws {StoreError} If the email could not be sent like this, or someone changed it meanwhile.
   */
  async save(
    key: EmailKey,
    words: EmailWords,
    operatorId: string,
    openedAt: string | null,
  ): Promise<void> {
    const checked = this.check(key, words);
    await this.deps.store.save(key, checked, operatorId, openedAt);
  }

  /** @param key The email and its language. @param openedAt When its words were saved. */
  async reset(key: EmailKey, openedAt: string | null): Promise<void> {
    await this.deps.store.forget(key, openedAt);
  }

  /** @param key The email and its language. @param words Its words. @returns It, with samples. */
  preview({ template, locale }: EmailKey, words: EmailWords): ComposedEmail {
    const data = this.sampleOf(template);
    return this.deps.composer.compose({ template, locale, data }, words);
  }

  /**
   * Send an email with samples to the operator who writes it.
   *
   * @param key The email and its language.
   * @param words Its words, saved or not.
   * @param operatorId Who receives it.
   * @returns Their address.
   * @throws {StoreError} If the store sends no email, or this one could not be sent like this.
   */
  async sendTest(key: EmailKey, words: EmailWords, operatorId: string): Promise<string> {
    const { db, emails, config } = this.deps;
    if (!findModule(config, "email")) {
      throw notAllowed("The store sends no email yet: turn on an email module first");
    }
    const draft = this.check(key, words);
    const { email } = await db
      .selectFrom("operator")
      .select("email")
      .where("id", "=", operatorId)
      .executeTakeFirstOrThrow();
    await emails.send(db, {
      ...key,
      to: email,
      idempotencyKey: `email-test:${randomUUID()}`,
      data: { ...this.sampleOf(key.template), draft },
    });
    return email;
  }

  /** @returns The words. @throws {StoreError} If the email could not be sent like this. */
  private check({ template, locale }: EmailKey, { action, ...words }: EmailWords): EmailWords {
    const refuse = (message: string) => invalid(message);
    if (!editedLocales(this.deps.config).includes(locale)) {
      throw refuse(`The store has no language ${locale}`);
    }
    const values = this.deps.catalog.values(template);
    const inSubject = namesIn(words.subject);
    const inBody = namesIn(words.body);
    const unknown = [...inSubject, ...inBody].find((name) => !Object.hasOwn(values, name));
    if (unknown !== undefined) throw refuse(`This email has no value {${unknown}}`);
    const lost = Object.keys(values).find(
      (name) => values[name]!.isEssential && !inBody.includes(name),
    );
    if (lost) throw refuse(`The text must show {${lost}}`);
    const uncertain = inSubject.find((name) => values[name]!.isOptional);
    if (uncertain) throw refuse(`{${uncertain}} can be missing: use it in the text only`);
    if (!this.deps.catalog.model(template).link) return { ...words, action: null };
    if (!action) throw refuse("Write the text of the button");
    if (namesIn(action).length > 0) throw refuse("The button cannot show a value");
    return { ...words, action };
  }

  /** @param template An email. @returns Values for a preview, with links to the store. */
  private sampleOf(template: EmailTemplate): Record<string, unknown> {
    const { catalog, config } = this.deps;
    const { link, group, replyTo } = catalog.model(template);
    const { identity } = config;
    const url = storeUrl(config);
    const samples = Object.entries(catalog.values(template)).map(([name, { sample }]) => [
      name,
      sample,
    ]);
    return {
      ...Object.fromEntries(samples),
      store_name: identity.name,
      support_email: identity.supportEmail,
      ...(replyTo && { [replyTo]: identity.supportEmail }),
      ...(link && { [link]: url }),
      ...(group === "orders" && { withdrawal_url: url }),
      items: [
        { title: "Sample item", quantity: 2 },
        { title: "Another sample item", quantity: 1 },
      ],
      withdrawn_items: [{ title: "Sample item", quantity: 1 }],
      trackings: [{ carrier: "Sample carrier", number: "ABC123456", url }],
    };
  }
}

/** @param text A text. @returns What it has between braces. */
function namesIn(text: string): string[] {
  return [...text.matchAll(BRACES)].map(([, name]) => name!);
}
