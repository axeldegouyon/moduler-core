import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { lookup, resolveMx } from "node:dns/promises";
import { isIP } from "node:net";
import {
  defineModule,
  type ContextOf,
  EmailRefusedError,
  type TransactionalMailer,
  type TransactionalMessage,
  z,
} from "@moduler/contracts";
import { createTransport } from "nodemailer";
import { isPublicAddress } from "../../platform/public-https.js";
import { CLOSED, domainOf, type MailTransport, toMail } from "./mail.js";

const PORT = 25;
const TIMEOUT_MS = 20_000;
/** A domain can name dozens of servers: the first ones are enough for one attempt. */
const MAX_SERVERS = 4;
const HOST_NAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/**
 * The server of the store delivers each email itself, to the mail server of its recipient. No
 * other program and no provider is needed, but the mailboxes only trust a server whose DNS records
 * say that it may send.
 */
export const direct = defineModule({
  family: "email",
  name: "server",
  title: "This server",
  settings: z.strictObject({
    /** The name of the server on the internet. Its address must lead back to it (reverse DNS). */
    hostname: z.string().trim().toLowerCase().regex(HOST_NAME, "must be a host name"),
    /** Names the signing key in the DNS. */
    selector: z
      .string()
      .regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/, "must be a lower-case word")
      .default("moduler"),
  }),
  secrets: ["dkimPrivateKey"],
  makeSecrets: { dkimPrivateKey: newSigningKey },
  dnsRecords: ({ settings: { hostname, selector }, secrets, fromAddress }) => {
    const domain = domainOf(fromAddress);
    const key = secrets.dkimPrivateKey;
    return [
      { type: "TXT", name: domain, value: `v=spf1 a:${hostname} ~all` },
      ...(key
        ? [
            {
              type: "TXT" as const,
              name: `${selector}._domainkey.${domain}`,
              value: `v=DKIM1; k=rsa; p=${publicPart(key)}`,
            },
          ]
        : []),
      { type: "TXT", name: `_dmarc.${domain}`, value: "v=DMARC1; p=none" },
      { type: "PTR", name: hostname, value: hostname },
    ];
  },
});

/** A mail server of a domain. */
export interface MailServer {
  /** Its name, which its certificate shows. */
  name: string;
  address: string;
}

/** What reaches the internet, which the tests replace. */
export interface DirectNetwork {
  /**
   * @param domain What follows the @ of an address.
   * @returns Its mail servers, the preferred one first; none when it takes no email.
   */
  serversOf(domain: string): Promise<MailServer[]>;
  /** @param server A mail server. @returns What talks to it. */
  connect(server: MailServer): MailTransport & { close?(): void };
}

/** Delivers the emails of the store without a provider. */
export class DirectMailer implements TransactionalMailer {
  readonly #network: DirectNetwork;

  /** @param context The name of the server and its key. @param network The internet. */
  constructor(context: ContextOf<typeof direct>, network?: DirectNetwork) {
    this.#network = network ?? internet(context);
  }

  /**
   * Deliver an email to the first mail server of its recipient that takes it.
   *
   * @param message The email.
   * @throws {EmailRefusedError} If the address does not exist, or its server refuses the email for
   *   good.
   * @throws When every server is away or asks to wait: the caller tries again later.
   */
  async send(message: TransactionalMessage): Promise<void> {
    const domain = domainOf(message.to);
    const servers = await this.#network.serversOf(domain);
    if (servers.length === 0) throw new EmailRefusedError(`${domain} takes no email`);
    let last: unknown;
    for (const server of servers.slice(0, MAX_SERVERS)) {
      const transport = this.#network.connect(server);
      try {
        await transport.sendMail(toMail(message));
        return;
      } catch (error) {
        if (isFinal(error)) throw new EmailRefusedError(`${server.name}: ${reasonOf(error)}`);
        last = error;
      } finally {
        transport.close?.();
      }
    }
    throw last;
  }
}

/**
 * Tell whether a server refused an email for good. A refusal of the connection itself is about
 * this server, not about the email: another attempt may work.
 *
 * @param error What the SMTP client threw.
 * @returns Whether to stop trying.
 */
function isFinal(error: unknown): boolean {
  const { responseCode = 0, command = "" } = error as { responseCode?: number; command?: string };
  return responseCode >= 500 && ["RCPT TO", "DATA"].includes(command);
}

/** @param error An error. @returns What the mail server answered, in one short line. */
function reasonOf(error: unknown): string {
  const { response, message } = error as { response?: string; message: string };
  return (response ?? message).replaceAll(/\s+/g, " ").slice(0, 200);
}

/** @param context The name of the server and its key. @returns The internet, as the store sees it. */
function internet({ settings, secrets, config }: ContextOf<typeof direct>): DirectNetwork {
  const from = config.emails.fromAddress ?? config.identity.supportEmail;
  return {
    serversOf,
    connect: ({ name, address }) =>
      createTransport({
        host: address,
        port: PORT,
        name: settings.hostname,
        // Encrypted when the other side can. Few mail servers have a certificate for their name, and
        // the alternative is to send in clear: who can show a false one can also remove the encryption.
        opportunisticTLS: true,
        // nosemgrep: problem-based-packs.insecure-transport.js-node.bypass-tls-verification.bypass-tls-verification
        tls: { servername: name, rejectUnauthorized: false },
        dkim: {
          domainName: domainOf(from),
          keySelector: settings.selector,
          privateKey: secrets.dkimPrivateKey!,
        },
        connectionTimeout: TIMEOUT_MS,
        greetingTimeout: TIMEOUT_MS,
        socketTimeout: TIMEOUT_MS,
        ...CLOSED,
      }),
  };
}

/**
 * Find the mail servers of a domain. Anyone can type an address whose domain leads inside the
 * network of the store: only public addresses are kept.
 *
 * @param domain The domain.
 * @returns Its servers, the preferred one first; none when it takes no email.
 * @throws When the DNS does not answer.
 */
async function serversOf(domain: string): Promise<MailServer[]> {
  const records = await resolveMx(domain).catch(ignoreMissing);
  // A single record without a name says that the domain takes no email (RFC 7505).
  if (records.length === 1 && !records[0]!.exchange) return [];
  const names = records.sort((a, b) => a.priority - b.priority).map(({ exchange }) => exchange);
  const servers: MailServer[] = [];
  // Without any record, the domain itself is the mail server (RFC 5321).
  for (const name of names.length > 0 ? names : [domain]) {
    if (isIP(name)) continue;
    const found = await lookup(name, { all: true }).catch(ignoreMissing);
    const address = found.find((one) => isPublicAddress(one.address))?.address;
    if (address) servers.push({ name, address });
  }
  return servers;
}

/** @param error Of the DNS. @returns Nothing, for a name that does not exist. @throws The others. */
function ignoreMissing(error: NodeJS.ErrnoException): [] {
  if (error.code === "ENOTFOUND" || error.code === "ENODATA") return [];
  throw error;
}

/** @returns A new key to sign the emails with. */
function newSigningKey(): string {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return privateKey;
}

/** @param privateKey A signing key. @returns Its public part, as the DNS shows it. */
function publicPart(privateKey: string): string {
  return createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64");
}
