import { chunkArray, isNonEmptyArray } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import type { BatchItem } from "drizzle-orm/batch";

import { createDatabaseClient, type DatabaseClient } from "~/infrastructure/database/client";
import type { IEnv } from "~/types";

export const D1_MAX_BOUND_PARAMETERS = 100;
const RESERVED_FILTER_PARAMETERS = 10;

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
}
