import { sampleContext } from "@modulerjs/config/testing";
import { emailContract } from "@modulerjs/email-testkit";
import { describe, it } from "vitest";
import smtp from "./index.ts";
import { type MailTransport, SmtpMailer } from "./server.ts";

type Mail = Parameters<MailTransport["sendMail"]>[0];

/** An SMTP server that keeps the emails, or refuses them. */
class FakeServer implements MailTransport {
  readonly mails: Mail[] = [];
  isDown = false;

  /** @inheritdoc */
  async sendMail(mail: Mail): Promise<void> {
    if (this.isDown) throw new Error("451 try again later");
    this.mails.push(mail);
  }
}

describe("SmtpMailer", () => {
  const contract = emailContract(() => {
    const server = new FakeServer();
    return {
      mailer: new SmtpMailer(
        sampleContext(smtp, { settings: { host: "smtp.example.com" } }),
        server,
      ),
      received: () =>
        server.mails.map(({ messageId, attachments = [], ...mail }) => ({
          ...mail,
          id: messageId,
          attachments: attachments.map(({ filename, content }) => ({
            filename,
            content: content.toString("base64"),
          })),
        })),
      refuse: () => {
        server.isDown = true;
      },
    };
  });
  for (const { name, run } of contract) it(name, run);
});
