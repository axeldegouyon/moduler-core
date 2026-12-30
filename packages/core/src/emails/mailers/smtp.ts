import {
  defineModule,
  type ContextOf,
  type TransactionalMailer,
  type TransactionalMessage,
  z,
} from "@moduler/contracts";
import { createTransport } from "nodemailer";
import { CLOSED, type MailTransport, toMail } from "./mail.js";

const TIMEOUT_MS = 10_000;

/** Any SMTP server: every email provider has one. */
export const smtp = defineModule({
  family: "email",
  name: "smtp",
  title: "SMTP",
  settings: z.strictObject({
    host: z.string().min(1),
    port: z.number().int().min(1).max(65_535).default(587),
    /** Without a user, the server must accept emails from this address. */
    user: z.string().min(1).optional(),
    /** TLS from the first byte, usually on port 465. Otherwise STARTTLS is required. */
    implicitTls: z.boolean().default(false),
    /** Allows a server without encryption. Only for a test server on the same machine. */
    allowPlainText: z.boolean().default(false),
  }),
  /** Of the user. */
  optionalSecrets: ["password"],
});

/** Sends the emails of the store through the SMTP server of a provider. */
export class SmtpMailer implements TransactionalMailer {
  /**
   * @param context The server and its password.
   * @param transport The SMTP client.
   */
  constructor(
    context: ContextOf<typeof smtp>,
    private readonly transport: MailTransport = connect(context),
  ) {}

  /** @inheritdoc */
  async send(message: TransactionalMessage): Promise<void> {
    await this.transport.sendMail(toMail(message));
  }
}

/** @param context The server and its password. @returns The client; it connects at the first email. */
function connect({ settings, secrets }: ContextOf<typeof smtp>): MailTransport {
  return createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.implicitTls,
    requireTLS: !settings.implicitTls && !settings.allowPlainText,
    ...(settings.user && { auth: { user: settings.user, pass: secrets.password } }),
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    ...CLOSED,
  });
}
