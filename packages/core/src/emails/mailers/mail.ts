import type { TransactionalMessage } from "@moduler/contracts";

/** An email, as an SMTP client takes it. */
export interface Mail {
  messageId: string;
  from: { name: string; address: string };
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; contentType: string; content: Buffer }[];
}

/** The part of an SMTP client that the mailers use. */
export interface MailTransport {
  sendMail(mail: Mail): Promise<unknown>;
}

/** Nothing in an email may make the server read a file or an address. */
export const CLOSED = { disableFileAccess: true, disableUrlAccess: true } as const;

/** @param message An email of the store. @returns It, for an SMTP client. */
export function toMail(message: TransactionalMessage): Mail {
  const { messageId, from, to, replyTo, subject, html, text, attachments } = message;
  return {
    // The same for each attempt, so that a server which knows it keeps one email only.
    messageId: `<${messageId}@${domainOf(from.address)}>`,
    ...{ from, to, replyTo, subject, html, text },
    ...(attachments?.length && {
      attachments: attachments.map(({ content, ...attachment }) => ({
        ...attachment,
        content: Buffer.from(content, "base64"),
      })),
    }),
  };
}

/** @param address An email address. @returns What follows its @, in lower case. */
export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf("@") + 1).toLowerCase();
}
