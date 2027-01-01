import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import { recordD1ResultMeta } from "@ngriffin_uk/polychat-ai-billing";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { timeServerPhase } from "@ngriffin_uk/polychat-utility-server/server-timing";
import {
  Column,
  DrizzleQueryError,
  fillPlaceholders,
  is,
  NoopLogger,
  type Query,
  type RelationalSchemaConfig,
  SQL,
  sql,
  type TablesRelationalConfig,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { NoopCache } from "drizzle-orm/cache/core";
import { D1PreparedQuery, SQLiteD1Session } from "drizzle-orm/d1";
import type { PreparedQuery } from "drizzle-orm/session";
import type { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";

const logger = getLogger({ prefix: "infrastructure/database" });

type PrepareQueryParameters = Parameters<
  SQLiteD1Session<Record<string, unknown>, TablesRelationalConfig>["prepareQuery"]
>;
type SelectedColumns = NonNullable<PrepareQueryParameters[1]>;

async function runDatabaseOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AssistantError) {
      throw error;
    }

    const cause = error instanceof DrizzleQueryError && error.cause ? error.cause : error;
    const message = cause instanceof Error ? cause.message : String(cause);

    logger.error("Database operation error:", { error: cause });
    throw new AssistantError(
      `Error executing database operation: ${message}`,
      ErrorType.UNKNOWN_ERROR,
      500,
      { originalError: cause },
    );
  }
}

async function meterResult<T extends D1Result>(execute: () => Promise<T>): Promise<T> {
  const result = await timeServerPhase("db", execute);

  recordD1ResultMeta(result.meta);

  return result;
}

export function createMeteredDatabase(database: D1Database): D1Database {
  return {
    prepare: (query: string) => database.prepare(query),
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      const results = await timeServerPhase("db", () => database.batch<T>(statements));

      for (const result of results) {
        recordD1ResultMeta(result.meta);
      }

      return results;
    },
    exec: (query: string) => database.exec(query),
    withSession: (constraintOrBookmark) => database.withSession(constraintOrBookmark),
    dump: () => database.dump(),
  };
}

function needsPositionalNames(fields: SelectedColumns): boolean {
  if (fields.length < 2) {
    return false;
  }

  const names = fields.map(({ field }) => {
    if (is(field, Column)) {
      return field.name;
    }

    return is(field, SQL.Aliased) ? field.fieldAlias : null;
  });

  return names.includes(null) || new Set(names).size < names.length;
}

function nameSelectionPositionally(query: string, fields: SelectedColumns): string {
  const names = fields.map((_, index) => `"c${index}"`).join(", ");

  return `with "positional"(${names}) as (${query}) select * from "positional"`;
}

function nameReturningPositionally(
  query: string,
  fields: SelectedColumns,
  dialect: SQLiteAsyncDialect,
): string {
  const columns = fields.map(({ field }, index) => sql`${field} as ${sql.identifier(`c${index}`)}`);
  const returning = dialect.sqlToQuery(sql.join(columns, sql`, `)).sql;

  return `${query.slice(0, query.lastIndexOf(" returning "))} returning ${returning}`;
}

function isPreparable(
  query: BatchItem<"sqlite">,
): query is BatchItem<"sqlite"> & { _prepare(): PreparedQuery } {
  return "_prepare" in query && typeof query._prepare === "function";
}

function prepareBatchItem(query: BatchItem<"sqlite">): PreparedQuery {
  if (!isPreparable(query)) {
    throw new AssistantError("Statement cannot run in a batch", ErrorType.INTERNAL_ERROR);
  }

  return query._prepare();
}

class MeteredD1PreparedQuery extends D1PreparedQuery {
  constructor(
    private readonly statement: D1PreparedStatement,
    private readonly preparedQuery: Query,
    private readonly mapsRows: boolean,
    queryMetadata: PrepareQueryParameters[5],
    cacheConfig: PrepareQueryParameters[6],
    fields: PrepareQueryParameters[1],
    executeMethod: PrepareQueryParameters[2],
    isResponseInArrayMode: boolean,
    customResultMapper: PrepareQueryParameters[4],
  ) {
    super(
      statement,
      preparedQuery,
      new NoopLogger(),
      new NoopCache(),
      queryMetadata,
      cacheConfig,
      fields,
      executeMethod,
      isResponseInArrayMode,
      customResultMapper,
    );
  }

  private bind(placeholderValues: Record<string, unknown> = {}): D1PreparedStatement {
    return this.statement.bind(...fillPlaceholders(this.preparedQuery.params, placeholderValues));
  }

  private fetch(placeholderValues?: Record<string, unknown>) {
    return runDatabaseOperation(() =>
      meterResult(() => this.bind(placeholderValues).all<Record<string, unknown>>()),
    );
  }

  override run(placeholderValues?: Record<string, unknown>) {
    return runDatabaseOperation(() => meterResult(() => this.bind(placeholderValues).run()));
  }

  override async all(placeholderValues?: Record<string, unknown>) {
    const result = await this.fetch(placeholderValues);

    return this.mapsRows ? this.mapAllResult(result, true) : result.results;
  }

  override async get(placeholderValues?: Record<string, unknown>) {
    const result = await this.fetch(placeholderValues);

    if (result.results.length === 0) {
      return undefined;
    }

    return this.mapsRows ? this.mapGetResult(result, true) : result.results[0];
  }
}

export class MeteredD1Session<
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
> extends SQLiteD1Session<TFullSchema, TSchema> {
  constructor(
    private readonly meteredDatabase: D1Database,
    private readonly queryDialect: SQLiteAsyncDialect,
    schema: RelationalSchemaConfig<TSchema> | undefined,
  ) {
    super(meteredDatabase, queryDialect, schema);
  }

  override prepareQuery(
    ...[
      query,
      fields,
      executeMethod,
      isResponseInArrayMode,
      customResultMapper,
      queryMetadata,
      cacheConfig,
    ]: PrepareQueryParameters
  ): D1PreparedQuery {
    const prepared =
      fields && needsPositionalNames(fields)
        ? { ...query, sql: this.namePositionally(query.sql, fields, queryMetadata?.type) }
        : query;

    return new MeteredD1PreparedQuery(
      this.meteredDatabase.prepare(prepared.sql),
      prepared,
      Boolean(fields ?? customResultMapper),
      queryMetadata,
      cacheConfig,
      fields,
      executeMethod,
      isResponseInArrayMode,
      customResultMapper,
    );
  }

  private namePositionally(
    query: string,
    fields: SelectedColumns,
    type: NonNullable<PrepareQueryParameters[5]>["type"] = "select",
  ): string {
    return type === "select"
      ? nameSelectionPositionally(query, fields)
      : nameReturningPositionally(query, fields, this.queryDialect);
  }

  override batch<T extends BatchItem<"sqlite">[] | readonly BatchItem<"sqlite">[]>(
    queries: T,
  ): Promise<unknown[]> {
    return runDatabaseOperation(async () => {
      const prepared = queries.map(prepareBatchItem);
      const results = await this.meteredDatabase.batch(
        prepared.map((statement) => {
          const query = statement.getQuery();

          return this.meteredDatabase.prepare(query.sql).bind(...query.params);
        }),
      );

      return prepared.map((statement, index) => statement.mapResult(results[index], true));
    });
  }
}
