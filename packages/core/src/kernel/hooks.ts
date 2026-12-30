import type { Db } from "../platform/database.js";
import type { StoreHooks } from "./hook-types.js";

type HookName = keyof StoreHooks;
type InputOf<Name extends HookName> = Parameters<StoreHooks[Name]>[1];
type OutputOf<Name extends HookName> = Awaited<ReturnType<StoreHooks[Name]>>;

/** What one module does at each moment. */
export interface HookOwner {
  name: string;
  isActive: boolean;
  hooks: Partial<StoreHooks>;
  /** Gives the module a database that knows its own tables. */
  scope<Database extends Db>(db: Database): Database;
}

/**
 * What concerns the data that a module already holds, whether it is turned on or not: people who
 * leave, and what becomes of the orders that it saw.
 */
const ABOUT_DATA: ReadonlySet<HookName> = new Set<HookName>([
  "order.cancelled",
  "order.value_lost",
  "order.delivered",
  "order.disputed",
  "payout.reported",
  "module.stopping",
  "customer.leaving",
  "customers.deleting",
  "orders.deleting",
  "person.export",
  "person.erase",
  "data.purge",
]);

/**
 * Calls the modules at the moments of the store, one after the other, in the transaction of what
 * happens. The core never names a module: it only says what happens.
 */
export class Hooks {
  #owners: readonly HookOwner[] = [];
  #version = "";

  /**
   * @param owners The modules of the store, in the order they are called.
   * @param version What changes when they may answer something else.
   */
  use(owners: readonly HookOwner[], version = ""): void {
    this.#owners = owners;
    this.#version = version;
  }

  /** Goes in the key of an answer that is kept, when the modules took part in it. */
  get version(): string {
    return this.#version;
  }

  /** @param name A moment. @returns Whether a module does something then. */
  has(name: HookName): boolean {
    return this.#at(name).length > 0;
  }

  /** @param module The name of a module. @returns Whether the store has it, turned on. */
  isOn(module: string): boolean {
    return this.#owners.some(({ name, isActive }) => isActive && name === module);
  }

  /**
   * Tell the modules what happens.
   *
   * @param name The moment.
   * @param db The transaction of what happens, or the database.
   * @param input What it is about.
   * @returns What each module answers, by its name. One that says nothing is left out.
   * @throws What a module throws: the whole transaction is then undone.
   */
  async call<Name extends HookName>(
    name: Name,
    db: Db,
    input: InputOf<Name>,
  ): Promise<{ module: string; answer: NonNullable<OutputOf<Name>> }[]> {
    const answers: { module: string; answer: NonNullable<OutputOf<Name>> }[] = [];
    for (const owner of this.#at(name)) {
      const hook = owner.hooks[name] as (db: Db, input: InputOf<Name>) => Promise<OutputOf<Name>>;
      const answer = await hook(owner.scope(db), input);
      if (answer !== undefined && answer !== null) answers.push({ module: owner.name, answer });
    }
    return answers;
  }

  /** @param name A moment. @returns The modules that do something then. */
  #at(name: HookName): HookOwner[] {
    return this.#owners.filter(
      ({ isActive, hooks }) => hooks[name] && (isActive || ABOUT_DATA.has(name)),
    );
  }
}
