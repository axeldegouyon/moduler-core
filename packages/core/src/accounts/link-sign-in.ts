import type { StoreConfig } from "@moduler/contracts";
import type { Emails, EmailTemplate } from "../emails/index.js";
import type { Changes } from "../platform/changes.js";
import { hashToken } from "../platform/crypto.js";
import type { Db } from "../platform/database.js";
import { unauthorized } from "../platform/errors.js";
import type { SignedLinks } from "../platform/links.js";
import type { Sessions } from "../platform/sessions.js";
import { isFirstTime } from "../webhooks/index.js";
import type { SignInGuard } from "./throttle.js";
import type { ActivityLog } from "./logs.js";

const MINUTES_PER_DAY = 24 * 60;

/** The people who sign in with a link: the customers, or those of a module. */
export interface Audience {
  /** What their sessions are for, such as `customer`. A session of one never opens another. */
  name: string;
  /** The email that brings the link. */
  template: EmailTemplate;
  /** The page that the link opens, without a slash at its start. */
  page: string;
  sessionDays: number;
  /** @param email An address. @returns Whether it may receive a link; everyone may by default. */
  isKnown?(email: string): Promise<boolean>;
  /** @param db The transaction. @param email Who opened the link. @returns Their id; null when they may not enter. */
  enter(db: Db, email: string): Promise<string | null>;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  emails: Pick<Emails, "send">;
  links: SignedLinks;
  sessions: Sessions;
  guard: Pick<SignInGuard, "mayEmail">;
  logs: Pick<ActivityLog, "recordSignIn">;
  config: Pick<StoreConfig, "identity" | "links">;
}

/**
 * Signs people in with a link sent to their email. They have no password, so there is none to guess
 * nor to steal.
 */
export class LinkSignIn {
  /** @param deps The emails, the links and the sessions. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Send a link. The answer never says whether the account exists.
   *
   * @param audience Who signs in.
   * @param email Their address.
   * @param locale The language of the email.
   */
  async request(audience: Audience, email: string, locale: string): Promise<void> {
    const { db, links, emails, config, guard } = this.deps;
    const address = email.trim().toLowerCase();
    if (audience.isKnown && !(await audience.isKnown(address))) return;
    if (!(await guard.mayEmail(address))) return;
    const { signInMinutes } = config.links;
    const purpose = purposeOf(audience);
    const url = links.link(
      locale,
      audience.page,
      purpose,
      address,
      signInMinutes / MINUTES_PER_DAY,
    );
    await emails.send(db, {
      template: audience.template,
      to: address,
      locale,
      idempotencyKey: `sign-in:${hashToken(url)}`,
      data: { store_name: config.identity.name, sign_in_url: url, valid_minutes: signInMinutes },
    });
  }

  /**
   * Open a session with the link of an email, which works once.
   *
   * @param audience Who signs in.
   * @param token What the link holds.
   * @param origin Where the request comes from, for the log.
   * @returns The token of the session.
   * @throws {StoreError} If the link does not work any more.
   */
  async confirm(
    audience: Audience,
    token: string,
    origin: { ip?: string; device?: string } = {},
  ): Promise<string> {
    const { changes, sessions, logs, links } = this.deps;
    const email = links.verify(purposeOf(audience), token);
    const id =
      email &&
      (await changes.run(async (db) =>
        (await isFirstTime(db, "sign-in", hashToken(token))) ? audience.enter(db, email) : null,
      ));
    await logs.recordSignIn({
      actor_type: audience.name,
      method: "EMAIL_LINK",
      outcome: id ? "SUCCEEDED" : "FAILED",
      ...(email && { email }),
      ...origin,
    });
    if (!id) throw unauthorized("This link is not valid any more");
    return sessions.issue(audience.name, id, audience.sessionDays);
  }
}

/** @param audience Who signs in. @returns What their links are for. */
const purposeOf = ({ name }: Audience): string => `${name}-sign-in`;
