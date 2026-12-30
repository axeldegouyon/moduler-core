import { createPublicKey } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EmailRefusedError, type TransactionalMessage } from "@moduler/contracts";
import { sampleContext } from "@moduler/tests/contracts";
import { createTransport } from "nodemailer";
import { afterAll, describe, expect, it } from "vitest";
import { direct, DirectMailer, type DirectNetwork } from "./direct.js";
import type { Mail } from "./mail.js";
import { sandbox, SandboxMailer } from "./sandbox.js";
import { smtp, SmtpMailer } from "./smtp.js";

const message: TransactionalMessage = {
  ...{ messageId: "id-1", template: "order_placed", locale: "en" },
  from: { name: "Sample", address: "shop@example.com" },
  ...{ to: "anna@example.org", replyTo: "help@example.com", subject: "Thanks" },
  ...{ html: "<p>Hello</p>", text: "Hello" },
  attachments: [
    {
      ...{ filename: "invoice.pdf", contentType: "application/pdf" },
      content: Buffer.from("PDF").toString("base64"),
    },
  ],
};
const PEM = direct.makeSecrets!.dkimPrivateKey!();
const context = sampleContext(
  direct as never,
  {
    settings: { hostname: "mail.example.com" },
    secrets: { dkimPrivateKey: PEM },
  } as never,
) as ConstructorParameters<typeof DirectMailer>[0];

/** @returns What a mail server answers: null when it takes the email. */
type Answer = { responseCode: number; command: string; response: string } | null;

/** @param answers What each server of the domain says, in their order. @returns The internet. */
function network(...answers: Answer[]) {
  const taken: { server: string; mail: Mail }[] = [];
  const asked: string[] = [];
  const internet: DirectNetwork = {
    serversOf: async () =>
      answers.map((_, index) => ({ name: `mx${index}.example.org`, address: `mx${index}` })),
    connect: ({ name }) => ({
      sendMail: async (mail) => {
        asked.push(name);
        const answer = answers[Number(name[2])]!;
        if (answer) throw Object.assign(new Error(answer.response), answer);
        taken.push({ server: name, mail });
      },
    }),
  };
  return { mailer: new DirectMailer(context, internet), taken, asked };
}
const busy = { responseCode: 451, command: "RCPT TO", response: "451 try again later" };
const unknown = { responseCode: 550, command: "RCPT TO", response: "550 no such user" };
const blocked = { responseCode: 554, command: "CONN", response: "554 who are you?" };

describe("an SMTP server", () => {
  it("receives everything that the email holds", async () => {
    const mails: Mail[] = [];
    const account = sampleContext(smtp, { settings: { host: "smtp.example.com" } });
    await new SmtpMailer(account, { sendMail: async (mail) => mails.push(mail) }).send(message);
    expect(mails).toEqual([
      expect.objectContaining({
        ...{ messageId: "<id-1@example.com>", to: "anna@example.org", subject: "Thanks" },
        ...{ replyTo: "help@example.com", html: "<p>Hello</p>", text: "Hello" },
        attachments: [
          { filename: "invoice.pdf", contentType: "application/pdf", content: Buffer.from("PDF") },
        ],
      }),
    ]);
  });

  it("tells when it refuses", async () => {
    const account = sampleContext(smtp, { settings: { host: "smtp.example.com" } });
    const refuse = { sendMail: () => Promise.reject(new Error("451")) };
    await expect(new SmtpMailer(account, refuse).send(message)).rejects.toThrow("451");
  });
});

describe("the server of the store", () => {
  it("delivers to the preferred server of the recipient", async () => {
    const { mailer, taken } = network(null, null);
    await mailer.send(message);
    expect(taken.map(({ server }) => server)).toEqual(["mx0.example.org"]);
  });

  it("asks the next one when the first one is away or does not want this server", async () => {
    const { mailer, taken } = network(blocked, busy, null);
    await mailer.send(message);
    expect(taken.map(({ server }) => server)).toEqual(["mx2.example.org"]);
  });

  it("lets the store try again when they all ask to wait", async () => {
    const error = await network(busy, blocked)
      .mailer.send(message)
      .catch((one) => one);
    expect(error).not.toBeInstanceOf(EmailRefusedError);
  });

  it("stops at an address that does not exist, without asking the others", async () => {
    const { mailer, asked } = network(unknown, null);
    await expect(mailer.send(message)).rejects.toThrow(EmailRefusedError);
    expect(asked).toEqual(["mx0.example.org"]);
  });

  it("stops at a domain that takes no email", async () => {
    await expect(network().mailer.send(message)).rejects.toThrow("example.org takes no email");
  });

  it("never connects inside the network of the store", async () => {
    const inside = { ...message, to: "anna@localhost" };
    await expect(new DirectMailer(context).send(inside)).rejects.toThrow("takes no email");
  });

  it("says what to add to the DNS, with the key that signs the emails", async () => {
    const records = direct.dnsRecords!({
      settings: { hostname: "mail.example.com", selector: "moduler" },
      ...{ secrets: { dkimPrivateKey: PEM }, fromAddress: "shop@example.com" },
    });
    expect(records.map(({ type, name }) => `${type} ${name}`)).toEqual([
      "TXT example.com",
      "TXT moduler._domainkey.example.com",
      "TXT _dmarc.example.com",
      "PTR mail.example.com",
    ]);
    expect(JSON.stringify(records)).not.toContain("PRIVATE");
    const signed = await createTransport({ streamTransport: true, buffer: true }).sendMail({
      ...{ from: "shop@example.com", to: "a@example.org", text: "Hello" },
      dkim: { domainName: "example.com", keySelector: "moduler", privateKey: PEM },
    });
    expect(String(signed.message)).toContain("DKIM-Signature: v=1; a=rsa-sha256");
    const shown = records[1]!.value.split("p=")[1]!;
    const key = createPublicKey({ key: Buffer.from(shown, "base64"), format: "der", type: "spki" });
    expect(key.export({ type: "spki", format: "pem" })).toBe(
      createPublicKey(PEM).export({ type: "spki", format: "pem" }),
    );
  });
});

describe("the sandbox", () => {
  const folder = mkdtempSync(join(tmpdir(), "moduler-emails-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("writes the email and its files, once", async () => {
    const mailer = new SandboxMailer(sampleContext(sandbox, { settings: { folder } }));
    await mailer.send(message);
    await mailer.send(message);
    const files = readdirSync(join(folder, "emails")).sort();
    expect(files).toEqual([
      "order_placed-id-1-invoice.pdf",
      "order_placed-id-1.html",
      "order_placed-id-1.txt",
    ]);
    expect(readFileSync(join(folder, "emails", files[2]!), "utf8")).toContain("Subject: Thanks");
  });
});
