import type { StoreConfig } from "@modulerjs/config";
import { emailContract } from "@modulerjs/testkit-email";
import { describe, expect, it } from "vitest";
import { smtp } from "./index.js";
import { type MailTransport, SmtpMailer } from "./server.js";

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
      mailer: new SmtpMailer({ config: {} as StoreConfig, env: {} }, server),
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

describe("smtp", () => {
  it("needs a password only when the server has a user", () => {
    const secretsFor = (settings: object) =>
      smtp.secrets!(smtp.settings.parse({ host: "smtp.example.com", ...settings }));
    expect(secretsFor({})).toEqual([]);
    expect(secretsFor({ user: "store" })).toEqual(["SMTP_PASSWORD"]);
  });
});
