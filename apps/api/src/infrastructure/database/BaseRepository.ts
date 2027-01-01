import { recordD1ResultMeta } from "@ngriffin_uk/polychat-ai-billing";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { chunkArray, isNonEmptyArray } from "@ngriffin_uk/polychat-utility-core";
import {
  AssistantError,
  ErrorType,
  getErrorMessage,
} from "@ngriffin_uk/polychat-utility-server/errors";
import { timeServerPhase } from "@ngriffin_uk/polychat-utility-server/server-timing";
import type { BatchItem } from "drizzle-orm/batch";

import { createDatabaseClient, type DatabaseClient } from "~/infrastructure/database/client";
import { QueryBuilder } from "~/infrastructure/database/QueryBuilder";
import type { IEnv } from "~/types";

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_$]*$/;

export const D1_MAX_BOUND_PARAMETERS = 100;
const RESERVED_FILTER_PARAMETERS = 10;

const logger = getLogger({ prefix: "repositories/BaseRepository" });

export abstract class BaseRepository<Environment extends Pick<IEnv, "DB"> = IEnv> {
  protected env: Environment;
  protected database: DatabaseClient;

  constructor(env: Environment) {
    if (!env?.DB) {
      throw new AssistantError("Database not configured", ErrorType.CONFIGURATION_ERROR);
    }

    this.env = env;
    this.database = createDatabaseClient(env.DB);
  }

  protected async runQuery<T>(
    query: string,
    params: unknown[],
    returnFirst: true,
  ): Promise<T | null>;
  protected async runQuery<T>(query: string, params?: unknown[], returnFirst?: false): Promise<T[]>;
  protected async runQuery<T>(
    query: string,
    params: unknown[] = [],
    returnFirst = false,
  ): Promise<T | T[] | null> {
    if (!this.env.DB) {
      throw new AssistantError("DB is not configured in runQuery", ErrorType.CONFIGURATION_ERROR);
    }

    try {
      const stmt = this.env.DB.prepare(query);
      const bound = stmt.bind(...params);

      if (returnFirst) {
        return await timeServerPhase("db", () => bound.first<T>());
      }

      const result = await timeServerPhase("db", () => bound.all<T>());

      recordD1ResultMeta(result.meta);

      return result.results;
    } catch (error) {
      logger.error("Database query error:", { error });
      throw new AssistantError(
        `Error executing database query: ${getErrorMessage(error)}`,
        ErrorType.UNKNOWN_ERROR,
        500,
        { originalError: error },
      );
    }
  }

  protected requireWrittenRow<TRow>(row: TRow | null | undefined): TRow {
    if (row === null || row === undefined) {
      throw new AssistantError(
        "The database did not return the saved row",
        ErrorType.DATABASE_ERROR,
      );
    }

    return row;
  }

  protected async executeStatements<TStatement extends BatchItem<"sqlite">>(
    statements: TStatement[],
  ): Promise<TStatement["_"]["result"][]> {
    return isNonEmptyArray(statements) ? this.database.batch(statements) : [];
  }

  protected static rowsPerInsert(columnCount: number): number {
    return Math.max(1, Math.floor(D1_MAX_BOUND_PARAMETERS / columnCount));
  }

  protected async selectInChunks<TValue, TRow>(
    values: readonly TValue[],
    select: (chunk: TValue[]) => Promise<TRow[]>,
  ): Promise<TRow[]> {
    const unique = [...new Set(values)];

    if (unique.length === 0) {
      return [];
    }

    const pages = chunkArray(unique, D1_MAX_BOUND_PARAMETERS - RESERVED_FILTER_PARAMETERS);

    return (await Promise.all(pages.map(select))).flat();
  }

  protected async executeRun(query: string, params: unknown[] = []): Promise<D1Result> {
    if (!this.env.DB) {
      throw new AssistantError("DB is not configured in executeRun", ErrorType.CONFIGURATION_ERROR);
    }

    try {
      const stmt = this.env.DB.prepare(query);
      const bound = stmt.bind(...params);
      const result = await timeServerPhase("db", () => bound.run());

      recordD1ResultMeta(result.meta);

      if (!result.success) {
        throw new AssistantError("Database operation failed", ErrorType.UNKNOWN_ERROR, 500, {
          meta: result.meta,
        });
      }

      return result;
    } catch (error) {
      if (error instanceof AssistantError) {
        throw error;
      }

      logger.error("Database execution error:", { error });
      throw new AssistantError(
        `Error executing database operation: ${getErrorMessage(error)}`,
        ErrorType.UNKNOWN_ERROR,
        500,
        { originalError: error },
      );
    }
  }

  protected async executeBatch<T = unknown>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    try {
      const results = await timeServerPhase("db", () => this.env.DB.batch<T>(statements));

      for (const result of results) {
        recordD1ResultMeta(result.meta);

        if (!result.success) {
          throw new AssistantError("Database transaction failed", ErrorType.DATABASE_ERROR);
        }
      }

      return results;
    } catch (error) {
      if (error instanceof AssistantError) {
        throw error;
      }

      logger.error("Database transaction error:", { error });
      throw new AssistantError(
        `Error executing database transaction: ${getErrorMessage(error)}`,
        ErrorType.UNKNOWN_ERROR,
        500,
        { originalError: error },
      );
    }
  }

  protected buildUpdateQuery(
    table: string,
    updates: Record<string, unknown>,
    allowedFields: string[],
    whereClause: string,
    whereValues: unknown[] = [],
    options: {
      jsonFields?: string[];
      transformer?: (field: string, value: unknown) => unknown;
      returning?: string;
    } = {},
  ): { query: string; values: unknown[] } | null {
    const builder = new QueryBuilder().update(table).set(updates, allowedFields, {
      jsonFields: options.jsonFields,
      transformer: options.transformer,
    });

    if (whereClause) {
      builder.where(whereClause, whereValues);
    }

    if (options.returning) {
      builder.returning(options.returning);
    }

    return builder.build();
  }

  protected buildInsertQuery(
    table: string,
    data: Record<string, unknown>,
    options: {
      jsonFields?: string[];
      returning?: string;
    } = {},
  ): { query: string; values: unknown[] } | null {
    const builder = new QueryBuilder()
      .insert(table)
      .values(data, { jsonFields: options.jsonFields });

    if (options.returning) {
      builder.returning(options.returning);
    }

    return builder.build();
  }

  protected buildSelectQuery(
    table: string,
    conditions: Record<string, unknown> = {},
    options: {
      columns?: string[];
      orderBy?: string;
      limit?: number;
      offset?: number;
    } = {},
  ): { query: string; values: unknown[] } {
    const builder = new QueryBuilder().select(
      options.columns && options.columns.length > 0 ? options.columns : ["*"],
    );

    builder.from(table);

    const { clause, values } = this.buildWhereFromConditions(conditions);

    if (clause) {
      builder.where(clause, values);
    }

    if (options.orderBy) {
      builder.orderBy(options.orderBy);
    }

    if (typeof options.limit === "number") {
      builder.limit(options.limit);
    }

    if (typeof options.offset === "number") {
      builder.offset(options.offset);
    }

    const result = builder.build();

    if (!result) {
      return { query: "", values: [] };
    }

    return result;
  }

  protected buildDeleteQuery(
    table: string,
    conditions: Record<string, unknown> = {},
    options: {
      returning?: string;
    } = {},
  ): { query: string; values: unknown[] } {
    const builder = new QueryBuilder().delete(table);

    const { clause, values } = this.buildWhereFromConditions(conditions);

    if (clause) {
      builder.where(clause, values);
    }

    if (options.returning) {
      builder.returning(options.returning);
    }

    const result = builder.build();

    if (!result) {
      return { query: "", values: [] };
    }

    return result;
  }

  private buildWhereFromConditions(conditions: Record<string, unknown>): {
    clause: string;
    values: unknown[];
  } {
    const clauses: string[] = [];
    const values: unknown[] = [];

    for (const [field, value] of Object.entries(conditions)) {
      if (value === undefined) {
        continue;
      }

      const sanitizedField = this.sanitizeIdentifier(field);

      if (value === null) {
        clauses.push(`${sanitizedField} IS NULL`);
        continue;
      }

      if (Array.isArray(value)) {
        if (value.length === 0) {
          clauses.push("1 = 0");
          continue;
        }

        const placeholders = value.map(() => "?").join(", ");

        clauses.push(`${sanitizedField} IN (${placeholders})`);
        values.push(...value);
        continue;
      }

      clauses.push(`${sanitizedField} = ?`);
      values.push(value);
    }

    return {
      clause: clauses.join(" AND "),
      values,
    };
  }

  private sanitizeIdentifier(identifier: string): string {
    const trimmed = identifier.trim();

    if (!trimmed) {
      throw new AssistantError("Invalid identifier: empty value", ErrorType.UNKNOWN_ERROR);
    }

    if (trimmed === "*") {
      return trimmed;
    }

    const parts = trimmed.split(".");

    const sanitizedParts = parts.map((part, index) => {
      if (!part) {
        throw new AssistantError(`Invalid identifier: ${identifier}`, ErrorType.UNKNOWN_ERROR);
      }

      if (part === "*") {
        if (index !== parts.length - 1) {
          throw new AssistantError(`Invalid identifier: ${identifier}`, ErrorType.UNKNOWN_ERROR);
        }

        return part;
      }

      if (!IDENTIFIER_PATTERN.test(part)) {
        throw new AssistantError(`Invalid identifier: ${identifier}`, ErrorType.UNKNOWN_ERROR);
      }

      return part;
    });

    return sanitizedParts.join(".");
  }
}
