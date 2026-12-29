import type { StoreConfig } from "@moduler/config";
import type { ActivityLog, SignInGuard } from "../accounts/index.js";
import type { Emails } from "../emails/index.js";
import type { Changes } from "../platform/changes.js";
import { hashToken } from "../platform/crypto.js";
import type { Db } from "../platform/database.js";
import { unauthorized } from "../platform/errors.js";
import type { SignedLinks } from "../platform/links.js";
import type { SessionActor, Sessions } from "../platform/sessions.js";
import { isFirstTime } from "../webhooks/index.js";
import type { Customers } from "./customers.js";

const MINUTES_PER_DAY = 24 * 60;

interface Dependencies {
  db: Db;
  changes: Changes;
  customers: Pick<Customers, "openAccount">;
  emails: Emails;
  links: SignedLinks;
  sessions: Sessions;
  guard: Pick<SignInGuard, "mayEmail">;
  logs: Pick<ActivityLog, "recordSignIn">;
  config: Pick<StoreConfig, "identity" | "links" | "security">;
}

/**
 * Signs the customers and the affiliates in with a link sent to their email. They have no password,
 * so there is none to guess nor to steal.
 */
export class SignIn {
  /** @param deps The customers, the emails and the sessions. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Send a link. The answer never says whether the account exists.
   *
   * @param actor Who signs in.
   * @param email Their address.
   * @param locale The language of the email.
   */
  async request(actor: SessionActor, email: string, locale: string): Promise<void> {
    const { db, links, emails, config, guard } = this.deps;
    const address = email.trim().toLowerCase();
    if (actor === "affiliate" && !(await this.#affiliate(db, address))) return;
    if (!(await guard.mayEmail(address))) return;
    const { signInMinutes } = config.links;
    const url = links.link(
      locale,
      actor === "customer" ? "account/sign-in" : "affiliates/sign-in",
      `${actor}-sign-in`,
      address,
      signInMinutes / MINUTES_PER_DAY,
    );
    await emails.send(db, {
      template: `${actor}_sign_in`,
      to: address,
      locale,
      idempotencyKey: `sign-in:${hashToken(url)}`,
      data: { store_name: config.identity.name, sign_in_url: url, valid_minutes: signInMinutes },
    });
  }

  /**
   * Open a session with the link of an email, which works once.
   *
   * @param actor Who signs in.
   * @param token What the link holds.
   * @param origin Where the request comes from, for the log.
   * @returns The token of the session.
   */
  async confirm(
    actor: SessionActor,
    token: string,
    origin: { ip?: string; device?: string } = {},
  ): Promise<string> {
    const { changes, customers, sessions, logs, links, config } = this.deps;
    const email = links.verify(`${actor}-sign-in`, token);
    const id =
      email &&
      (await changes.run(async (db) => {
        if (!(await isFirstTime(db, "sign-in", hashToken(token)))) return null;
        return actor === "customer"
          ? customers.openAccount(db, email)
          : ((await this.#affiliate(db, email))?.id ?? null);
      }));
    await logs.recordSignIn({
      actor_type: actor,
      method: "EMAIL_LINK",
      outcome: id ? "SUCCEEDED" : "FAILED",
      ...(email && { email }),
      ...origin,
    });
    if (!id) throw unauthorized("This link is not valid any more");
    const { customerSessionDays, affiliateSessionDays } = config.security;
    const days = actor === "customer" ? customerSessionDays : affiliateSessionDays;
    return sessions.issue(actor, id, days);
  }

  /** @param db The database. @param email An address. @returns The affiliate who has it, unless they left. */
  #affiliate(db: Db, email: string): Promise<{ id: string } | undefined> {
    return db
      .selectFrom("affiliate")
      .select("id")
      .where("contact_email", "=", email)
      .where("status", "!=", "CLOSED")
      .executeTakeFirst();
  }
}
