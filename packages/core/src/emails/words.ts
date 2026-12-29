import type { EmailTemplate } from "@moduler/config";
import type { Selectable } from "kysely";
import type { Changes } from "../platform/changes.js";
import { type Db, lockKey } from "../platform/database.js";
import { conflict } from "../platform/errors.js";
import type { EmailTextTable } from "./tables.js";

type EmailTextRow = Selectable<EmailTextTable>;

/** The words of an email. */
export interface EmailWords {
  subject: string;
  /** Paragraphs, with an empty line between them. */
  body: string;
  /** The text of the button; null for an email without one. */
  action: string | null;
}

/** An email in a language. */
export interface EmailKey {
  template: EmailTemplate;
  locale: string;
}

/** Keeps the words that the operators changed. */
export class EmailTexts {
  /** @param db The database. @param changes Its transactions. */
  constructor(
    private readonly db: Db,
    private readonly changes: Changes,
  ) {}

  /** @param template One email; all of them by default. @returns The words that were changed. */
  list(template?: EmailTemplate): Promise<EmailTextRow[]> {
    return this.db
      .selectFrom("email_text")
      .selectAll()
      .$if(template !== undefined, (query) => query.where("template", "=", template!))
      .execute();
  }

  /**
   * Find the words of an operator for an email.
   *
   * @param template The email.
   * @param locales The languages that suit the reader, the best one first.
   * @returns The words, or null when nobody changed this email.
   */
  async wordsFor(template: EmailTemplate, locales: readonly string[]): Promise<EmailWords | null> {
    const rows = await this.list(template);
    return locales.flatMap((locale) => rows.find((row) => row.locale === locale) ?? [])[0] ?? null;
  }

  /**
   * Keep the words of an operator, instead of the default ones or of older ones.
   *
   * @param key The email and its language.
   * @param words The words.
   * @param operatorId Who writes them.
   * @param openedAt When the words that the operator opened were saved; null for the default ones.
   * @throws {StoreError} If someone else changed the email meanwhile.
   */
  async save(
    key: EmailKey,
    words: EmailWords,
    operatorId: string,
    openedAt: string | null,
  ): Promise<void> {
    const values = { ...words, updated_by: operatorId, updated_at: new Date() };
    await this.changes.run(async (db) => {
      await assertUnchanged(db, key, openedAt);
      await db
        .insertInto("email_text")
        .values({ ...key, ...values })
        .onConflict((conflict) => conflict.columns(["template", "locale"]).doUpdateSet(values))
        .execute();
    });
  }

  /** Go back to the default words. @see {@link save} */
  async forget(key: EmailKey, openedAt: string | null): Promise<void> {
    await this.changes.run(async (db) => {
      await assertUnchanged(db, key, openedAt);
      await db
        .deleteFrom("email_text")
        .where("template", "=", key.template)
        .where("locale", "=", key.locale)
        .execute();
    });
  }
}

/**
 * Make sure that nobody saved an email since an operator opened it.
 *
 * @param db A transaction, which then holds the email.
 * @param key The email and its language.
 * @param openedAt When the words that the operator opened were saved; null for the default ones.
 * @throws {StoreError} If someone did.
 */
async function assertUnchanged(db: Db, key: EmailKey, openedAt: string | null): Promise<void> {
  await lockKey(db, `email:${key.template}:${key.locale}`);
  const current = await db
    .selectFrom("email_text")
    .select("updated_at")
    .where("template", "=", key.template)
    .where("locale", "=", key.locale)
    .executeTakeFirst();
  const savedAt = current?.updated_at.getTime() ?? null;
  if (savedAt !== (openedAt === null ? null : new Date(openedAt).getTime())) {
    throw conflict("Someone else changed this email: reload it first");
  }
}
