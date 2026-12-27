import type { Context, InferTypeOf } from "@medusajs/framework/types";
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils";
import type { EmailTemplate } from "@modulerjs/config";
import { lockKey } from "../../lib/sql";
import { EmailText } from "./models";

export type EmailTextRecord = InferTypeOf<typeof EmailText>;

/** The words of an email, as an operator writes them. */
export interface EmailWords {
  subject: string;
  /** Light Markdown, with `{values}`. */
  body: string;
  /** The label of the button, or null when the email has none. */
  action: string | null;
}

/** Names an email in one language. */
export interface EmailKey {
  template: EmailTemplate;
  locale: string;
}

/** The emails that operators rewrote in the admin. */
export default class EmailsModuleService extends MedusaService({ EmailText }) {
  /**
   * Find the words of an operator for an email.
   *
   * @param template The email.
   * @param locales The languages that suit the reader, the best one first.
   * @returns The words, or null when nobody changed this email.
   */
  async wordsFor(
    template: EmailTemplate,
    locales: readonly string[],
  ): Promise<EmailTextRecord | null> {
    const rows = await this.listEmailTexts({ template, locale: [...locales] });
    return locales.flatMap((locale) => rows.find((row) => row.locale === locale) ?? [])[0] ?? null;
  }

  /**
   * Keep the words of an operator, instead of the default ones or of older ones.
   *
   * @param key The email and its language.
   * @param words The words.
   * @param operatorId Who writes them.
   * @param openedAt When the words that the operator opened were saved; null for the default ones.
   * @param sharedContext Medusa's transaction context.
   * @throws {MedusaError} If someone else changed the email meanwhile.
   */
  @InjectTransactionManager()
  async saveWords(
    key: EmailKey,
    words: EmailWords,
    operatorId: string,
    openedAt: string | null,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    const current = await this.lockedRow(key, openedAt, sharedContext);
    const values = { ...words, updated_by: operatorId };
    if (current) await this.updateEmailTexts({ id: current.id, ...values }, sharedContext);
    else await this.createEmailTexts({ ...key, ...values }, sharedContext);
  }

  /**
   * Go back to the default words.
   *
   * @param key The email and its language.
   * @param openedAt When the words that the operator opened were saved.
   * @param sharedContext Medusa's transaction context.
   * @throws {MedusaError} If someone else changed the email meanwhile.
   */
  @InjectTransactionManager()
  async forgetWords(
    key: EmailKey,
    openedAt: string | null,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    const current = await this.lockedRow(key, openedAt, sharedContext);
    if (current) await this.deleteEmailTexts(current.id, sharedContext);
  }

  /** Let one operator at a time change an email. @returns Its row, the one that was opened. */
  private async lockedRow(
    key: EmailKey,
    openedAt: string | null,
    sharedContext: Context,
  ): Promise<EmailTextRecord | undefined> {
    await lockKey(sharedContext, `email:${key.template}:${key.locale}`);
    const [current] = await this.listEmailTexts({ ...key }, {}, sharedContext);
    const savedAt = current?.updated_at.getTime() ?? null;
    if (savedAt !== (openedAt === null ? null : new Date(openedAt).getTime())) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "Someone else changed this email: reload it first",
      );
    }
    return current;
  }
}
