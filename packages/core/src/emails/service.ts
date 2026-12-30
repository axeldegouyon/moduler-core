import {
  type EmailAttachment,
  EmailRefusedError,
  languageOf,
  type StoreConfig,
  type TransactionalMailer,
  type TransactionalMessage,
} from "@moduler/contracts";
import { type Db, json } from "../platform/database.js";
import { newId } from "../platform/ids.js";
import { defineJob, type Queue } from "../platform/queue.js";
import { stableUuid } from "../platform/subject.js";
import type { EmailTemplate } from "./catalog.js";
import type { EmailComposer } from "./composer.js";
import type { EmailTexts, EmailWords } from "./words.js";

/** Sends an email that was asked for. */
export const sendEmail = defineJob<{ id: string }>("send-email");

/** An email to send. */
export interface Email {
  template: EmailTemplate;
  to: string;
  locale: string;
  /** The same key never sends a second email. */
  idempotencyKey: string;
  /** What its text shows. Dates may be texts. */
  data: Record<string, unknown>;
}

interface Dependencies {
  db: Db;
  queue: Pick<Queue, "send">;
  texts: Pick<EmailTexts, "wordsFor">;
  composer: EmailComposer;
  mailer: TransactionalMailer;
  config: Pick<StoreConfig, "identity" | "emails">;
  /** Draws the documents that go with an email, when it leaves. */
  attach: (
    template: EmailTemplate,
    data: Readonly<Record<string, unknown>>,
  ) => Promise<EmailAttachment[]>;
}

/** Writes the emails to send, then sends them. */
export class Emails {
  /** @param deps The words, the layout and the server that sends. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Ask for an email. It leaves in a moment, and is tried again if the server that sends it fails.
   *
   * @param db The transaction that it follows, or the database.
   * @param email The email.
   */
  async send(db: Db, email: Email): Promise<void> {
    const id = newId("email");
    const written = await db
      .insertInto("email_log")
      .values({
        id,
        idempotency_key: email.idempotencyKey,
        template: email.template,
        recipient: email.to.trim().toLowerCase(),
        locale: email.locale,
        data: json(email.data),
      })
      .onConflict((conflict) => conflict.column("idempotency_key").doNothing())
      .executeTakeFirst();
    if (written.numInsertedOrUpdatedRows === 1n) await this.deps.queue.send(db, sendEmail, { id });
  }

  /**
   * Send an email that was asked for.
   *
   * @param id The email.
   * @throws When the server that sends it fails: the job tries again.
   */
  async deliver(id: string): Promise<void> {
    const { db, texts, composer, mailer, config, attach } = this.deps;
    const email = await db
      .selectFrom("email_log")
      .selectAll()
      .where("id", "=", id)
      .where("status", "!=", "SENT")
      .executeTakeFirst();
    // It was sent, or the person it was for asked to be forgotten.
    if (!email) return;
    const { template, locale } = email;
    const { draft, ...data } = email.data as { draft?: EmailWords } & Record<string, unknown>;
    const words =
      draft ?? (await texts.wordsFor(template, [...new Set([locale, languageOf(locale)])]));
    const attachments = draft ? [] : await attach(template, data);
    const message: TransactionalMessage = {
      // The same for each attempt, so that a server which knows it sends one email only.
      messageId: stableUuid(`email:${email.idempotency_key}`),
      template,
      from: {
        name: config.identity.name,
        address: config.emails.fromAddress ?? config.identity.supportEmail,
      },
      to: email.recipient,
      locale,
      ...composer.compose({ template, locale, data }, words),
      ...(attachments.length > 0 && { attachments }),
    };
    try {
      await mailer.send(message);
    } catch (error) {
      if (!(error instanceof EmailRefusedError)) throw error;
      await this.giveUp(id, error);
      return;
    }
    await db
      .updateTable("email_log")
      // What it said may hold a link that signs someone in: it is not kept.
      .set({ status: "SENT", sent_at: new Date(), data: "{}", last_error: null })
      .where("id", "=", id)
      .execute();
  }

  /** @param id An email that could not be sent. @param error The last reason. */
  async giveUp(id: string, error: Error): Promise<void> {
    await this.deps.db
      .updateTable("email_log")
      .set({ status: "FAILED", last_error: error.message.slice(0, 500), data: "{}" })
      .where("id", "=", id)
      .execute();
  }

  /** @param to Someone who asked to be forgotten. @param db The transaction that forgets them. */
  async forget(to: string, db: Db = this.deps.db): Promise<void> {
    await db.deleteFrom("email_log").where("recipient", "=", to.trim().toLowerCase()).execute();
  }

  /** @param before Delete the emails that are older. */
  async purge(before: Date): Promise<void> {
    await this.deps.db.deleteFrom("email_log").where("created_at", "<", before).execute();
  }
}
