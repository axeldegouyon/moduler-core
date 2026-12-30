import { randomUUID } from "node:crypto";
import { EVENT_SCHEMA_VERSION, type EventName } from "@moduler/contracts";
import { encrypt, randomToken } from "../platform/crypto.js";
import type { Db } from "../platform/database.js";
import { invalid, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { assertPublicHttpsUrl, ForbiddenDestinationError } from "../platform/public-https.js";
import type { SignedPost } from "./outgoing.js";

/** What an operator says of a webhook. */
export interface EndpointInput {
  url: string;
  event_types: EventName[];
  purpose: "OPERATIONS" | "MARKETING";
}

interface Dependencies {
  db: Db;
  encryptionKey: string;
  post: SignedPost;
  /** The events that run the orders and the contracts. The rest tells how people behave. */
  operations: ReadonlySet<string>;
}

/** The addresses that hear of what happens in the store. */
export class WebhookEndpoints {
  /** @param deps The database, the key of the secrets and what sends the calls. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns The webhooks, without their secrets. */
  async list() {
    return this.deps.db
      .selectFrom("webhook_endpoint")
      .select(["id", "url", "event_types", "purpose", "is_active", "consecutive_failures"])
      .select(["created_at", "updated_at", "updated_by"])
      .orderBy("created_at")
      .execute();
  }

  /** @param input The webhook. @param operatorId Who adds it. @returns Its id and its secret, which is shown once. */
  async create(input: EndpointInput, operatorId: string): Promise<{ id: string; secret: string }> {
    this.#validate(input);
    const [id, secret] = [newId("whend"), newSecret()];
    await this.deps.db
      .insertInto("webhook_endpoint")
      .values({
        ...{ id, ...input, updated_by: operatorId },
        secret_encrypted: encrypt(secret, this.deps.encryptionKey),
      })
      .execute();
    return { id, secret };
  }

  /** @param id A webhook. @param changes What changes. @param operatorId Who changes it. */
  async change(
    id: string,
    changes: Partial<EndpointInput> & { is_active?: boolean },
    operatorId: string,
  ): Promise<void> {
    const current = await this.#read(id);
    this.#validate({ ...(current as EndpointInput), ...changes });
    await this.#write(id, {
      ...changes,
      updated_by: operatorId,
      ...(changes.is_active !== undefined && { consecutive_failures: 0 }),
    });
  }

  /** @param id A webhook. @param operatorId Who asks. @returns Its new secret; the former one stops to work. */
  async rotateSecret(id: string, operatorId: string): Promise<string> {
    const secret = newSecret();
    await this.#write(id, {
      secret_encrypted: encrypt(secret, this.deps.encryptionKey),
      updated_by: operatorId,
    });
    return secret;
  }

  /** @param id A webhook, which is forgotten with its deliveries. */
  async remove(id: string): Promise<void> {
    await this.deps.db.deleteFrom("webhook_endpoint").where("id", "=", id).execute();
  }

  /** @param id A webhook. @returns Whether it takes a test event, and what it answers. */
  async sendTest(id: string): Promise<{ is_accepted: boolean; response_code: number | null }> {
    const result = await this.deps.post(await this.#read(id), {
      event_id: randomUUID(),
      type: "webhook.test",
      schema_version: EVENT_SCHEMA_VERSION,
      occurred_at: new Date().toISOString(),
      subject_id: randomUUID(),
      data: {},
    });
    return {
      is_accepted: result.status === "SENT",
      response_code: "responseCode" in result ? (result.responseCode ?? null) : null,
    };
  }

  /** @param id A webhook. @returns It, with its secret. */
  async #read(id: string) {
    const endpoint = await this.deps.db
      .selectFrom("webhook_endpoint")
      .select(["url", "event_types", "purpose", "secret_encrypted"])
      .where("id", "=", id)
      .executeTakeFirst();
    if (!endpoint) throw notFound("Unknown webhook");
    return endpoint;
  }

  /** @param id A webhook. @param changes The columns that change. */
  async #write(id: string, changes: Record<string, unknown>): Promise<void> {
    const { numUpdatedRows } = await this.deps.db
      .updateTable("webhook_endpoint")
      .set({ ...changes, updated_at: new Date() })
      .where("id", "=", id)
      .executeTakeFirst();
    if (numUpdatedRows === 0n) throw notFound("Unknown webhook");
  }

  /** @param input A webhook. @throws {StoreError} If it is not public, or if it would receive the behaviour of people without their consent. */
  #validate({ url, purpose, event_types }: EndpointInput): void {
    try {
      assertPublicHttpsUrl(url);
    } catch (error) {
      if (!(error instanceof ForbiddenDestinationError)) throw error;
      throw invalid(error.message);
    }
    if (purpose !== "OPERATIONS") return;
    const behaviour = event_types.filter((name) => !this.deps.operations.has(name));
    if (behaviour.length > 0) {
      throw invalid(`Only a MARKETING endpoint can receive: ${behaviour.join(", ")}`);
    }
  }
}

/** @returns A secret for a webhook. */
const newSecret = () => `whsec_${randomToken()}`;
