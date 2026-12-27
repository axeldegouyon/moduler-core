import assert from "node:assert/strict";
import type { TransactionalMailer, TransactionalMessage } from "@modulerjs/config";
import { type ContractCase, contractOf } from "@modulerjs/config/contract";

export type { ContractCase } from "@modulerjs/config/contract";

/** An email as the service received it. */
export type ReceivedEmail = Pick<
  TransactionalMessage,
  "from" | "to" | "replyTo" | "subject" | "html" | "text"
> & {
  /** What tells two emails apart. */
  id: string;
  /** The files, in base64. */
  attachments: { filename: string; content: string }[];
};

/** What the tests of a mailer provide so that the contract can exercise it. */
export interface EmailHarness {
  mailer: TransactionalMailer;
  /** @returns What the service received, in order. */
  received(): ReceivedEmail[];
  /** Make the service refuse every email from now on. */
  refuse(): void;
}

const message: TransactionalMessage = {
  messageId: "7f3c1a52-6f0b-4f43-9f57-1a2b3c4d5e6f",
  template: "order_placed",
  from: { name: "Sample & Co", address: "store@example.com" },
  to: "shopper@example.com",
  replyTo: "help@example.com",
  locale: "en",
  subject: "Your order 1001 is confirmed – été",
  html: "<!doctype html><html><body><p>Thank you – été</p></body></html>",
  text: "Thank you – été",
};

/**
 * List the checks every `TransactionalMailer` must pass, for any test runner:
 *
 *     for (const { name, run } of emailContract(createHarness)) it(name, run);
 *
 * @param createHarness Builds a fresh mailer and what stands for its service.
 * @returns The cases, each failing with an assertion error.
 */
export function emailContract(
  createHarness: () => EmailHarness | Promise<EmailHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);
  return [
    contract("sends an email as Moduler wrote it", async ({ mailer, received }) => {
      await mailer.send(message);
      const [email, ...others] = received();
      assert.ok(email, "nothing was sent");
      assert.equal(others.length, 0, "it was sent more than once");
      for (const key of ["to", "replyTo", "subject", "html", "text"] as const) {
        assert.equal(email[key], message[key], `the ${key} changed`);
      }
      assert.deepEqual(email.from, message.from);
      assert.deepEqual(email.attachments, []);
    }),

    contract("sends the files of an email", async ({ mailer, received }) => {
      const file = { filename: "2026-000001.pdf", content: "JVBERi0=" };
      await mailer.send({
        ...message,
        attachments: [{ ...file, contentType: "application/pdf" }],
      });
      assert.deepEqual(received()[0]?.attachments, [file]);
    }),

    contract("gives the same id to an email that is sent again", async ({ mailer, received }) => {
      await mailer.send(message);
      await mailer.send(message);
      await mailer.send({ ...message, messageId: "another" });
      const ids = new Set(received().map(({ id }) => id));
      assert.equal(ids.size, 2, "a repeated email must keep its id, and another have its own");
    }),

    contract("fails when the service refuses, so that Moduler tries again", async (harness) => {
      harness.refuse();
      await assert.rejects(harness.mailer.send(message));
    }),
  ];
}
