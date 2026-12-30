import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { type InstalledModule, type ModuleFamily, moduleFolder } from "@moduler/contracts";
import type { Core, CoreOptions } from "../../packages/core/src/index.js";
import {
  importStore,
  type ImportReport,
  openStore,
  openTestCore,
  runCommand,
  type StoreAnswers,
  type TestCore,
} from "../../packages/core/src/testing.js";
import paymentSandbox from "./bank/index.js";
import createBank, { type SandboxPayments } from "./bank/server.js";
import supplierSandbox from "./supplier/index.js";
import createSupplier, { type SandboxSupplierAdapter } from "./supplier/server.js";
import { dayIn } from "../../packages/core/src/platform/day.js";
import { type Kysely, sql } from "kysely";
import { Client, cookiesOf } from "./http.js";
import { Inbox } from "./inbox.js";
import { FEATURES, type FeatureServices, type FeatureTables } from "./modules.js";
import { CATALOG, FEATURE_SETTINGS, SETTINGS, SETUP } from "./sample.js";
import { Shopper } from "./shopper.js";

/** A store to open. */
export interface TestStoreOptions {
  /** What it has besides the sandboxes of the suppliers and of the payments. */
  modules?: readonly InstalledModule[];
  /** What its operator answered; a sample store by default. */
  answers?: StoreAnswers;
  /** Its categories and its products; null for none. */
  catalog?: { categories?: readonly object[] } | null;
  env?: Record<string, string>;
  /** What it can look like; the theme of the core by default. */
  themes?: CoreOptions["themes"];
}

/** Who works in the admin of a test. */
export type Role = "OWNER" | "MANAGER" | "SUPPORT";

/** The file that receives the logs of the stores, if any. */
const logs = process.env.TEST_LOGS;
const DAY_MS = 86_400_000;
/**
 * What a store needs to count the requests. The tests share Redis: its own secret gives a store
 * counters of its own.
 *
 * @returns The variables.
 */
export const countsRequests = (): Record<string, string> => ({
  REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://localhost:6379",
  MODULER_SIGNING_SECRET: randomBytes(32).toString("hex"),
});
/** The store forgets what an email said once it left. The tests read it here. */
const KEEP_EMAILS = `
  create table test_email (at bigserial, template text, data jsonb);
  create function keep_email() returns trigger language plpgsql as $$
  begin
    insert into test_email (template, data) values (new.template, new.data);
    return new;
  end $$;
  create trigger keep_email after insert on email_log for each row execute function keep_email();
`;

/** The services that a store of a test talks to. They stay the same when a setting changes. */
interface Services {
  supplier: SandboxSupplierAdapter;
  bank: SandboxPayments;
}

/** @param services Receives the services. @returns The modules that every store of a test has. */
function sandboxes(services: Partial<Services>): InstalledModule[] {
  const supplier = createSupplier as unknown as (context: object) => SandboxSupplierAdapter;
  const bank = createBank as unknown as (context: object) => SandboxPayments;
  return [
    {
      definition: supplierSandbox as unknown as InstalledModule["definition"],
      create: (context) => (services.supplier ??= supplier(context)),
    },
    {
      definition: paymentSandbox as unknown as InstalledModule["definition"],
      create: (context) => (services.bank ??= bank(context)),
    },
  ];
}

/** A whole store on a database of its own, with a sample catalog. */
export class TestStore {
  /** Buys without an account. */
  readonly shopper: Shopper;

  private constructor(
    private readonly test: TestCore,
    private readonly services: Services,
    /** The mailbox that receives its emails. */
    readonly inbox: Inbox,
  ) {
    this.shopper = new Shopper(test.core.app, (sku) => this.variantId(sku));
  }

  /** @param options What it is made of. @returns The store, open. */
  static async open(options: TestStoreOptions = {}): Promise<TestStore> {
    const { modules = [], answers = {}, catalog = CATALOG, env = {}, themes } = options;
    const services: Partial<Services> = {};
    const inbox = new Inbox();
    const test = await openTestCore(
      {
        ...{ modules: [...sandboxes(services), inbox.module, ...FEATURES, ...modules], env },
        ...(themes && { themes }),
        // To see what fails, name a file: TEST_LOGS=/tmp/store.log.
        ...(logs && { write: (line: string) => appendFileSync(logs, `${line.trimEnd()}\n`) }),
      },
      {
        setup: SETUP,
        ...answers,
        // A new store has no checkout: most tests need one.
        settings: { "checkout.disabled": false, ...(answers.settings ?? SETTINGS) },
        modules: [
          { family: "supplier", name: "sandbox" },
          { family: "payment", name: "system" },
          { family: "payment", name: "sandbox" },
          { family: "email", name: "inbox" },
          ...FEATURES.map(({ definition: { family, name } }) => ({
            ...{ family, name, settings: FEATURE_SETTINGS[name] ?? {} },
          })),
          ...(answers.modules ?? []),
        ],
      },
    );
    await sql.raw(KEEP_EMAILS).execute(test.core.db);
    const store = new TestStore(test, services as Services, inbox);
    await store.#useSupplier();
    if (catalog) await store.import(catalog);
    return store;
  }

  /** A new store tells its supplier by hand: here, the sample one ships the orders. */
  async #useSupplier(): Promise<void> {
    const { suppliers, supplierSync } = this.own("product-physical");
    const { id } = await suppliers.active();
    await this.tables("product-physical")
      .updateTable("supplier")
      .set({ adapter_key: "sandbox" })
      .where("id", "=", id)
      .execute();
    await supplierSync.rates();
  }

  /** @param sku A variant. @returns Its id. */
  async variantId(sku: string): Promise<string> {
    const { id } = await this.db
      .selectFrom("variant")
      .select("id")
      .where("sku", "=", sku)
      .executeTakeFirstOrThrow();
    return id;
  }

  /** @param catalog Categories and products to bring in. @returns What came. */
  import({
    categories = [],
    ...products
  }: {
    categories?: readonly object[];
  }): Promise<ImportReport[]> {
    return importStore(this.core, [
      { input: { type: "category", categories } },
      { input: { type: "product", ...products } },
    ]);
  }

  /** The supplier that the store simulates. */
  get supplier(): SandboxSupplierAdapter {
    return this.services.supplier;
  }

  /** The bank that the payment `sandbox` simulates. */
  get bank(): SandboxPayments {
    // It is built at the first payment.
    this.features.adapters.get("sandbox");
    return this.services.bank;
  }

  /** The store. */
  get core(): Core {
    return this.test.core;
  }

  /** Its services, with the settings of the moment. */
  get features(): Core["features"] {
    return this.core.features;
  }

  /** Its database. */
  get db(): Core["db"] {
    return this.core.db;
  }

  /**
   * Do everything that waits to be done.
   *
   * @param isLate Whether to do also what waits for a later time.
   * @returns How many jobs failed.
   */
  work(isLate = false): Promise<number> {
    return this.core.platform.queue.drain(isLate);
  }

  /**
   * Sign a customer or an affiliate in, as the link of their email does.
   *
   * @param email Who.
   * @param actor What they are.
   * @returns Who calls the store from now on.
   */
  async signIn(email: string, actor: "customer" | "affiliate" = "customer"): Promise<Shopper> {
    const path = actor === "customer" ? "/store/sign-in" : "/store/affiliates/sign-in";
    await this.shopper.post(path, { email });
    const last = (await this.sent(`${actor}_sign_in`)).at(-1);
    const token = String(last?.sign_in_url).split("#token=")[1];
    const { data } = await this.shopper.post(`${path}/confirm`, { token });
    return this.shopper.as(data.token);
  }

  /**
   * Create an operator and sign them in.
   *
   * @param role What they may do.
   * @param hasSecondFactor Whether they set up a second factor.
   * @returns Who calls the admin from now on.
   */
  async operator(role: Role = "OWNER", hasSecondFactor = true): Promise<Operator> {
    const { db, features } = this;
    const email = `operator-${randomBytes(6).toString("hex")}@example.com`;
    const password = randomBytes(16).toString("hex");
    const { password: passwords } = await features.operators.auth.$context;
    const id = await features.operators.add(
      db,
      { email, name: "Operator", role },
      await passwords.hash(password),
    );
    // Each one has an address of their own: a test that guesses passwords slows its address down.
    const ip = `10.${[...randomBytes(3)].join(".")}`;
    const answer = await this.core.app.request("/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ email, password }),
    });
    const cookie = cookiesOf(answer);
    if (hasSecondFactor) {
      await db
        .updateTable("operator")
        .set({ two_factor_enabled: true })
        .where("id", "=", id)
        .execute();
    }
    return new Operator(this.core.app, { cookie, "x-forwarded-for": ip }, id, email, password);
  }

  /** @param family A family. @param name A module. @param isActive Whether it is turned on. */
  async turn(family: ModuleFamily, name: string, isActive: boolean): Promise<void> {
    const { settings } = this.core.platform;
    if (!isActive) return settings.turnOff(family, [name], null);
    const known = this.features.state.modules.find(
      (one) => one.family === family && one.name === name,
    );
    const row = known ?? { family, name, settings: {}, secrets: null };
    await settings.saveModule({ ...row, is_active: true }, [], null);
  }

  /** @param name A feature. @returns Its services, as its routes have them. */
  own<Name extends keyof FeatureServices>(name: Name): FeatureServices[Name] {
    const { parts } = this.features.installed.get(name)!;
    return parts.services as FeatureServices[Name];
  }

  /** @param name A feature. @returns The database, as this feature sees it. */
  tables<Name extends keyof FeatureTables>(name: Name): Kysely<FeatureTables[Name]> {
    const { scope } = this.features.installed.get(name)!;
    return scope(this.db) as unknown as Kysely<FeatureTables[Name]>;
  }

  /** @param folder A feature. @param settings Those to change. */
  async adjust(folder: string, settings: Record<string, unknown>): Promise<void> {
    const { modules } = this.features.state;
    const known = modules.find((one) => moduleFolder(one) === folder)!;
    const row = { ...known, settings: { ...known.settings, ...settings } };
    await this.core.platform.settings.saveModule(row, [], null);
  }

  /** @param orderId An order of physical products. @returns Where its delivery is. */
  async stageOf(orderId: string): Promise<string | null> {
    const row = await this.db
      .selectFrom("fulfilment")
      .select("stage")
      .where("order_id", "=", orderId)
      .executeTakeFirst();
    return row?.stage ?? null;
  }

  /** @returns The day where the store is, as `YYYY-MM-DD`. */
  today(): string {
    return dayIn(this.features.config.identity.timeZone, new Date());
  }

  /** @param values The settings to change, by name. */
  async change(values: Record<string, unknown>): Promise<void> {
    await this.core.platform.settings.change(this.features.base, values as never, "test");
  }

  /**
   * Move an order to the past, with everything that depends on its age.
   *
   * @param orderId The order.
   * @param days How far.
   */
  async age(orderId: string, days: number): Promise<void> {
    const at = new Date(Date.now() - days * DAY_MS);
    await this.db.updateTable("order").set({ created_at: at }).where("id", "=", orderId).execute();
  }

  /**
   * Run a command of the server.
   *
   * @param command What it asks for.
   * @param said Receives each line at once, for a command that stops in the middle.
   * @returns What it says.
   */
  async command(command: object, said: string[] = []): Promise<string[]> {
    await runCommand(this.core, command, (line) => said.push(line));
    return said;
  }

  /** Do what an update of the store does before it answers. */
  async deployAgain(): Promise<void> {
    await openStore(this.core);
  }

  /** @returns The events that were published, by name. */
  async events(name?: string) {
    return this.db
      .selectFrom("event_outbox")
      .selectAll()
      .$if(name !== undefined, (query) => query.where("name", "=", name!))
      .orderBy("occurred_at")
      .execute();
  }

  /** @param template An email. @returns What it said each time, the first one first. */
  async sent(template: string): Promise<Record<string, unknown>[]> {
    const { rows } = await sql<{ data: Record<string, unknown> }>`
      select data from test_email where template = ${template} order by at`.execute(this.db);
    return rows.map(({ data }) => data);
  }

  /** @returns What the store wrote to someone, the first one first. */
  async emails(recipient?: string) {
    return this.db
      .selectFrom("email_log")
      .selectAll()
      .$if(recipient !== undefined, (query) => query.where("recipient", "=", recipient!))
      .orderBy("created_at")
      .execute();
  }

  /** @returns The titles of what the operators were alerted of. */
  async alerts(): Promise<string[]> {
    const alerts = await this.features.alerts.list(1000);
    return alerts.map(({ title }) => title).reverse();
  }

  /** @param options Of another server. @returns It, on the same database. */
  another(options?: Parameters<TestCore["another"]>[0]): Promise<Core> {
    return this.test.another(options);
  }

  /** Close everything, and drop the database. */
  close(): Promise<void> {
    return this.test.close();
  }
}

/** An operator who is signed in. */
export class Operator extends Client {
  /** @param server The store. @param headers With their session. @param id Theirs. @param email Theirs. @param password Theirs. */
  constructor(
    server: ConstructorParameters<typeof Client>[0],
    headers: Record<string, string>,
    readonly id: string,
    readonly email: string,
    readonly password: string,
  ) {
    super(server, headers);
  }
}
