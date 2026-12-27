import {
  type AdapterContext,
  settingsOf,
  type TransactionalMailer,
  type TransactionalMessage,
} from "@modulerjs/config";
import { createTransport } from "nodemailer";
import { smtp } from "./index.js";

const TIMEOUT_MS = 10_000;

/** The part of an SMTP client the adapter uses. */
export interface MailTransport {
  sendMail(message: {
    messageId: string;
    from: { name: string; address: string };
    to: string;
    replyTo: string;
    subject: string;
    html: string;
    text: string;
    attachments?: { filename: string; contentType: string; content: Buffer }[];
  }): Promise<unknown>;
}

/** Sends transactional emails through any SMTP server. */
export class SmtpMailer implements TransactionalMailer {
  /**
   * @param context The store config and its secrets.
   * @param transport The SMTP client.
   */
  constructor(
    context: AdapterContext,
    private readonly transport: MailTransport = createSmtpTransport(context),
  ) {}

  /** @inheritdoc */
  async send(message: TransactionalMessage): Promise<void> {
    const { messageId, from, to, replyTo, subject, html, text, attachments } = message;
    await this.transport.sendMail({
      messageId: `<${messageId}@${from.address.split("@")[1]}>`,
      from,
      to,
      replyTo,
      subject,
      html,
      text,
      ...(attachments?.length && {
        attachments: attachments.map(({ content, ...attachment }) => ({
          ...attachment,
          content: Buffer.from(content, "base64"),
        })),
      }),
    });
  }
}

/**
 * Connect to the store's SMTP server.
 *
 * @param context The store config and its secrets.
 * @returns The client; it connects at the first email.
 * @throws {Error} If the store does not send its emails by SMTP.
 */
function createSmtpTransport({ config, env }: AdapterContext): MailTransport {
  const server = settingsOf(config, smtp);
  return createTransport({
    host: server.host,
    port: server.port,
    secure: server.implicitTls,
    requireTLS: !server.implicitTls && !server.allowPlainText,
    ...(server.user && { auth: { user: server.user, pass: env.SMTP_PASSWORD } }),
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    // Nothing in an email may make the server read a file or an address.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}
