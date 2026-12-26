import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StoreConfig, TransactionalMessage } from "@modulerjs/config";
import { SandboxMailer } from "@modulerjs/module-email-sandbox/server";
import { afterAll, describe, expect, it } from "vitest";
import { emailContract, type EmailHarness } from "./contract.js";

const folder = mkdtempSync(join(tmpdir(), "moduler-sandbox-"));
afterAll(() => rmSync(folder, { recursive: true }));
const config = {
  integrations: [{ family: "email", name: "sandbox", settings: { folder } }],
} as unknown as StoreConfig;

const harness = (): EmailHarness => {
  const mailer = new SandboxMailer({ config });
  return {
    mailer,
    received: () =>
      [...mailer.sent.values()].map(({ messageId, attachments = [], ...email }) => ({
        ...email,
        id: messageId,
        attachments: attachments.map(({ filename, content }) => ({ filename, content })),
      })),
    refuse: () => {
      mailer.isDown = true;
    },
  };
};

describe("the email sandbox", () => {
  for (const { name, run } of emailContract(harness)) it(name, run);

  it("leaves an email that a browser opens, and its files", () => {
    const files = readdirSync(join(folder, "emails"));
    const page = files.find((file) => file.endsWith(".html"))!;
    expect(readFileSync(join(folder, "emails", page), "utf8")).toContain("Thank you – été");
    expect(files.some((file) => file.endsWith("2026-000001.pdf"))).toBe(true);
  });
});

describe("the contract", () => {
  const caseNamed = (words: string, create: () => EmailHarness) =>
    emailContract(create).find(({ name }) => name.includes(words))!;

  it("catches a mailer that hides a refusal", async () => {
    const quiet = () => {
      const { mailer, ...rest } = harness();
      return {
        ...rest,
        mailer: {
          send: (email: TransactionalMessage) => mailer.send(email).catch(() => undefined),
        },
      };
    };
    await expect(caseNamed("refuses", quiet).run()).rejects.toThrow();
  });

  it("catches a mailer that drops the files", async () => {
    const lossy = (): EmailHarness => {
      const { mailer, ...rest } = harness();
      return {
        ...rest,
        mailer: { send: ({ attachments: _lost, ...email }) => mailer.send(email) },
      };
    };
    await expect(caseNamed("files", lossy).run()).rejects.toThrow();
  });
});
