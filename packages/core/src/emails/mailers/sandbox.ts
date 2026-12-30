import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  type ContextOf,
  defineModule,
  type TransactionalMailer,
  type TransactionalMessage,
  z,
} from "@moduler/contracts";

/** Keeps the emails in files, for a developer to read. Nothing leaves. */
export const sandbox = defineModule({
  family: "email",
  name: "sandbox",
  title: "Development: files",
  isSandbox: true,
  settings: z.strictObject({
    /** Where the files go, from the folder of the app. Git and the development server ignore it. */
    folder: z.string().min(1).default(".sandbox"),
  }),
});

/** Writes each email in `emails`, in the folder of the sandbox, and sends nothing. */
export class SandboxMailer implements TransactionalMailer {
  readonly #folder: string;

  /** @param context Where the files go. */
  constructor({ settings }: Pick<ContextOf<typeof sandbox>, "settings">) {
    this.#folder = join(settings.folder, "emails");
  }

  /** @inheritdoc */
  async send(message: TransactionalMessage): Promise<void> {
    const { messageId, template, html, text, attachments = [] } = message;
    const name = join(this.#folder, `${template}-${messageId}`);
    await mkdir(this.#folder, { recursive: true });
    // The id is in the name, so an email that is sent again replaces its own file.
    await writeFile(`${name}.html`, html);
    await writeFile(`${name}.txt`, `${headersOf(message)}\n\n${text}\n`);
    for (const { filename, content } of attachments) {
      await writeFile(`${name}-${basename(filename)}`, Buffer.from(content, "base64"));
    }
  }
}

/** @param message An email. @returns Who it goes to and what it is about, as a mailbox shows it. */
function headersOf({ from, to, replyTo, subject }: TransactionalMessage): string {
  return [
    `From: ${from.name} <${from.address}>`,
    `To: ${to}`,
    `Reply-To: ${replyTo}`,
    `Subject: ${subject}`,
  ].join("\n");
}
