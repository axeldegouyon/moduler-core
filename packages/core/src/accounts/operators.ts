import type { StoreConfig } from "@moduler/contracts";
import type { Emails } from "../emails/index.js";
import type { Changes } from "../platform/changes.js";
import { hashToken, randomToken } from "../platform/crypto.js";
import { type Db, isDuplicate, lockKey } from "../platform/database.js";
import { conflict, invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { SignedInOperator } from "../http.js";
import { type AuthDependencies, buildAuth } from "./auth.js";

/** Taken by whatever changes who is an owner, so that one is always left. */
const LOCK = "operator";
/** How better-auth names a password, and the token that lets someone choose one. */
const PASSWORD = "credential";
const CHOOSE_PASSWORD = "reset-password";
const INVITE_MS = 3 * 86_400_000;

export type OperatorRole = SignedInOperator["role"];

/** Someone of the team. */
export interface OperatorView {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: OperatorRole | null;
  status: "ACTIVE" | "INVITED";
  has_second_factor: boolean;
  created_at: Date;
}
export interface OperatorChanges {
  email?: string;
  name?: string;
  phone?: string | null;
  role?: OperatorRole;
}

interface Dependencies extends AuthDependencies {
  changes: Changes;
  emails: Emails;
  config: AuthDependencies["config"] & Pick<StoreConfig, "defaultLocale">;
}

/** The people who work in the admin. */
export class Operators {
  #auth: ReturnType<typeof buildAuth> | undefined;

  /** @param deps The database, the emails and the settings. */
  constructor(private readonly deps: Dependencies) {}

  /** What signs them in. It is built at its first use, because most processes never need it. */
  get auth(): ReturnType<typeof buildAuth> {
    return (this.#auth ??= buildAuth(this.deps));
  }

  /**
   * Find who makes a request.
   *
   * @param headers The headers, with the cookie of the session.
   * @returns The operator, or null when nobody is signed in.
   */
  async signedIn(headers: Headers): Promise<{
    operator: SignedInOperator & { role: OperatorRole | null };
    hasSecondFactor: boolean;
  } | null> {
    const session = await this.auth.api.getSession({ headers });
    if (!session) return null;
    const user = session.user as unknown as {
      id: string;
      email: string;
      name: string;
      role: OperatorRole | null;
      twoFactorEnabled: boolean | null;
    };
    const { id, email, name, role } = user;
    return {
      operator: { id, email, name, role: role as OperatorRole },
      hasSecondFactor: user.twoFactorEnabled === true,
    };
  }

  /** @returns Everybody, the first one first. */
  async list(): Promise<OperatorView[]> {
    const rows = await this.deps.db
      .selectFrom("operator")
      .select(["id", "email", "name", "phone", "role", "two_factor_enabled", "created_at"])
      .select((row) =>
        row
          .exists(
            row
              .selectFrom("operator_credential")
              .select("operator_credential.id")
              .whereRef("operator_id", "=", "operator.id"),
          )
          .as("has_password"),
      )
      .orderBy("created_at")
      .execute();
    return rows.map(({ has_password, two_factor_enabled, ...operator }) => ({
      ...operator,
      status: has_password ? "ACTIVE" : "INVITED",
      has_second_factor: two_factor_enabled,
    }));
  }

  /** @returns Whether the store has someone who can change everything. */
  async hasOwner(): Promise<boolean> {
    const owner = await this.#owners(this.deps.db).limit(1).executeTakeFirst();
    return owner !== undefined;
  }

  /**
   * Create an owner with a password, from the server of the store.
   *
   * @param person Their email and their password.
   * @returns False when they are there already: their password is not changed.
   */
  async createOwner({ email, password }: { email: string; password: string }): Promise<boolean> {
    const { adminPasswordLength } = this.deps.config.security;
    const address = email.trim().toLowerCase();
    if (!address.includes("@") || password.length < adminPasswordLength) {
      throw invalid(`Give an email and a password of at least ${adminPasswordLength} characters`);
    }
    const { hash } = (await this.auth.$context).password;
    const secret = await hash(password);
    return this.deps.changes.run(async (db) => {
      await lockKey(db, LOCK);
      const known = await db
        .selectFrom("operator")
        .select("id")
        .where("email", "=", address)
        .executeTakeFirst();
      if (known) {
        const owner = await this.#owners(db).limit(1).executeTakeFirst();
        if (!owner) await this.#setRole(db, known.id, "OWNER", null);
        return false;
      }
      await this.add(db, { email: address, name: nameIn(address), role: "OWNER" }, secret);
      return true;
    });
  }

  /**
   * Write someone down.
   *
   * @param db The transaction.
   * @param person Who.
   * @param password Their password, as the store keeps it: never the password itself. Without
   *   one, they choose it with the link of their invitation.
   * @returns Their id.
   */
  async add(
    db: Db,
    person: { email: string; name: string; role: OperatorRole; phone?: string | null; by?: string },
    password?: string,
  ): Promise<string> {
    const id = newId("oper");
    try {
      await db
        .insertInto("operator")
        .values({
          ...{ id, email: person.email, name: person.name, role: person.role },
          phone: person.phone ?? null,
          updated_by: person.by ?? null,
        })
        .execute();
    } catch (error) {
      if (isDuplicate(error)) throw conflict("This email already has an account");
      throw error;
    }
    if (password) {
      await db
        .insertInto("operator_credential")
        .values({
          id: newId("auth"),
          ...{ operator_id: id, account_id: id, provider_id: PASSWORD, password },
        })
        .execute();
    }
    return id;
  }

  /**
   * Invite someone. They choose their password with the link of an email.
   *
   * @param person Who, and what they may do.
   * @param operatorId Who invites them.
   */
  async invite(
    person: { email: string; name?: string; phone?: string | null; role: OperatorRole },
    operatorId: string,
  ): Promise<void> {
    const email = person.email.trim().toLowerCase();
    await this.deps.changes.run(async (db) => {
      const name = person.name?.trim() || nameIn(email);
      const id = await this.add(db, { ...person, email, name, by: operatorId });
      await this.#sendInvite(db, id, email);
    });
  }

  /** @param id Someone who did not answer their invitation. The former link stops working. */
  async resend(id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const operator = (await this.list()).find((one) => one.id === id);
      if (!operator) throw notFound("Unknown account");
      if (operator.status === "ACTIVE") throw notAllowed("This invitation was already accepted");
      await db.deleteFrom("operator_verification").where("value", "=", id).execute();
      await this.#sendInvite(db, id, operator.email);
    });
  }

  /**
   * Change someone.
   *
   * @param id Who.
   * @param changes What changes.
   * @param operatorId Who changes it.
   * @returns What the log keeps of it.
   */
  async change(id: string, changes: OperatorChanges, operatorId: string): Promise<string[]> {
    const { role, ...rest } = changes;
    const email = changes.email?.trim().toLowerCase();
    return this.deps.changes.run(async (db) => {
      await lockKey(db, LOCK);
      const before = await this.#read(db, id);
      if (role && role !== before.role) await this.#setRole(db, id, role, operatorId);
      try {
        await db
          .updateTable("operator")
          .set({ ...rest, ...(email && { email }), updated_by: operatorId, updated_at: new Date() })
          .where("id", "=", id)
          .execute();
      } catch (error) {
        if (isDuplicate(error)) throw conflict("This email already has an account");
        throw error;
      }
      return Object.keys(changes).map((name) =>
        name === "role" && role !== before.role ? `role: ${before.role} → ${role}` : name,
      );
    });
  }

  /**
   * Remove someone. Their sessions end at once.
   *
   * @param id Who.
   * @param operatorId Who removes them; null for a command on the server.
   */
  async remove(id: string, operatorId: string | null): Promise<void> {
    if (id === operatorId) throw notAllowed("You cannot remove your own account");
    await this.deps.changes.run(async (db) => {
      await lockKey(db, LOCK);
      const before = await this.#read(db, id);
      await this.#keepAnOwner(db, before);
      await db.deleteFrom("operator_verification").where("value", "=", id).execute();
      await db.deleteFrom("operator").where("id", "=", id).execute();
    });
  }

  /**
   * Find whose sign-in waits for its second factor.
   *
   * @param identifier What the cookie of the sign-in names.
   * @returns Their email, for the log.
   */
  async waitingFor(identifier: string): Promise<string | undefined> {
    const row = await this.deps.db
      .selectFrom("operator_verification")
      .innerJoin("operator", "operator.id", "operator_verification.value")
      .select("operator.email")
      .where("identifier", "=", identifier)
      .executeTakeFirst();
    return row?.email;
  }

  /**
   * End the sessions of someone, except one: the others were opened without the second factor.
   *
   * @param id Who.
   * @param headers With the cookie of the session that stays.
   */
  async endOtherSessions(id: string, headers: Headers): Promise<void> {
    const kept = await this.auth.api.getSession({ headers });
    await this.deps.db
      .deleteFrom("operator_session")
      .where("operator_id", "=", id)
      .where("token", "!=", kept?.session.token ?? "")
      .execute();
  }

  /** @param db The transaction. @param id Someone. @returns Their row. */
  async #read(db: Db, id: string) {
    const operator = await db
      .selectFrom("operator")
      .select(["id", "email", "role"])
      .where("id", "=", id)
      .executeTakeFirst();
    if (!operator) throw notFound("Unknown account");
    return operator;
  }

  /** @param db The transaction. @param id Someone. @param role Their new role. @param by Who gives it. */
  async #setRole(db: Db, id: string, role: OperatorRole, by: string | null): Promise<void> {
    if (role !== "OWNER") await this.#keepAnOwner(db, await this.#read(db, id));
    await db
      .updateTable("operator")
      .set({ role, updated_by: by, updated_at: new Date() })
      .where("id", "=", id)
      .execute();
  }

  /** @param db The transaction, which holds the lock. @param operator Who is no longer an owner. */
  async #keepAnOwner(db: Db, operator: { id: string; role: string | null }): Promise<void> {
    if (operator.role !== "OWNER") return;
    const owners = await this.#owners(db).execute();
    const others = owners.filter(({ id }) => id !== operator.id);
    // Someone who was only invited can always go.
    if (others.length > 0 || !owners.some(({ id }) => id === operator.id)) return;
    throw notAllowed("The store needs an owner: give this role to someone else first");
  }

  /** @param db The database. @returns The owners who have a password. */
  #owners(db: Db) {
    return db
      .selectFrom("operator")
      .select("operator.id")
      .where("role", "=", "OWNER")
      .where((row) =>
        row.exists(
          row
            .selectFrom("operator_credential")
            .select("operator_credential.id")
            .whereRef("operator_id", "=", "operator.id"),
        ),
      );
  }

  /** @param db The transaction. @param id Someone new. @param email Their address. */
  async #sendInvite(db: Db, id: string, email: string): Promise<void> {
    const { emails, config, environment } = this.deps;
    const token = randomToken();
    // The same token as for a forgotten password, but it lasts longer.
    await db
      .insertInto("operator_verification")
      .values({
        id: newId("auth"),
        identifier: `${CHOOSE_PASSWORD}:${token}`,
        value: id,
        expires_at: new Date(Date.now() + INVITE_MS),
      })
      .execute();
    const url = new URL("/app/invite", environment.adminUrl);
    url.hash = `token=${token}`;
    await emails.send(db, {
      template: "operator_invite",
      to: email,
      locale: config.defaultLocale,
      idempotencyKey: `operator-invite:${hashToken(token)}`,
      data: { store_name: config.identity.name, invite_url: url.href },
    });
  }

  /** @param now Forget the sessions and the links that ended before then. */
  async purge(now: Date): Promise<void> {
    const { db } = this.deps;
    await db.deleteFrom("operator_session").where("expires_at", "<", now).execute();
    await db.deleteFrom("operator_verification").where("expires_at", "<", now).execute();
  }
}

/** @param email An address. @returns What to call someone until they write their name. */
const nameIn = (email: string): string => email.split("@")[0]!;
