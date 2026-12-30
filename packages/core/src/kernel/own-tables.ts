import {
  type Kysely,
  type KyselyPlugin,
  OperationNodeTransformer,
  type PluginTransformQueryArgs,
  type PluginTransformResultArgs,
  type QueryId,
  type QueryResult,
  type RootOperationNode,
  SchemableIdentifierNode,
  type SelectModifierNode,
  type Transaction,
  type UnknownRow,
} from "kysely";
import { adopt } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import type { Tables } from "../tables.js";

/** The database, or a transaction of it, with the tables of a module besides those of the core. */
export type OwnDb<Own extends object> = Kysely<Tables & Own> | Transaction<Tables & Own>;

/** Runs the changes of a module, each in one transaction. */
export interface OwnChanges<Own extends object> {
  /**
   * Do a change, whole or not at all.
   *
   * @param work Writes with the transaction that it receives.
   * @param db The transaction to join, when there is one.
   * @returns What `work` returns.
   */
  run<T>(work: (db: Transaction<Tables & Own>) => Promise<T>, db?: Db): Promise<T>;
}

/** Puts the tables of a module in its schema, whatever the query. */
class Transformer extends OperationNodeTransformer {
  /** @param schema The schema of the module. @param names Its tables. */
  constructor(
    private readonly schema: string,
    private readonly names: ReadonlySet<string>,
  ) {
    super();
  }

  protected override transformSchemableIdentifier(
    node: SchemableIdentifierNode,
    queryId?: QueryId,
  ): SchemableIdentifierNode {
    const found = super.transformSchemableIdentifier(node, queryId);
    const { name } = found.identifier;
    if (found.schema || !this.names.has(name)) return found;
    return SchemableIdentifierNode.createWithSchema(this.schema, name);
  }

  protected override transformSelectModifier(
    node: SelectModifierNode,
    queryId?: QueryId,
  ): SelectModifierNode {
    // `for update of` takes the name of a table of the query, never its schema.
    const { of, ...modifier } = super.transformSelectModifier({ ...node, of: undefined }, queryId);
    void of;
    return { ...modifier, ...(node.of && { of: node.of }) };
  }
}

/**
 * Lets a module write the names of its tables alone. They are in a schema of their own, so that
 * they all go with the module; those of the core stay where they are.
 */
export class OwnTables implements KyselyPlugin {
  readonly #transformer: Transformer;
  /** Those that already know the tables. A transaction goes from one service to the next. */
  readonly #scoped = new WeakSet<object>();

  /** @param schema The schema of the module. @param names Its tables. */
  constructor(schema: string, names: readonly string[]) {
    this.#transformer = new Transformer(schema, new Set(names));
  }

  /** @inheritdoc */
  transformQuery({ node, queryId }: PluginTransformQueryArgs): RootOperationNode {
    return this.#transformer.transformNode(node, queryId);
  }

  /** @inheritdoc */
  async transformResult({ result }: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return result;
  }

  /**
   * @param db The database, or a transaction of the store.
   * @returns The same one, which also knows the tables of the module.
   */
  scope<Database extends Db>(db: Database): Database {
    if (this.#scoped.has(db)) return db;
    const own = db.withPlugin(this) as Database;
    this.#scoped.add(own);
    if (db.isTransaction) adopt(own, db);
    return own;
  }
}
