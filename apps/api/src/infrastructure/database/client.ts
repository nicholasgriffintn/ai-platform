import type { D1Database } from "@cloudflare/workers-types";
import {
  createTableRelationsHelpers,
  extractTablesRelationalConfig,
  type ExtractTablesWithRelations,
} from "drizzle-orm";
import { DrizzleD1Database } from "drizzle-orm/d1";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";

import * as schema from "./schema";
import { createMeteredDatabase, MeteredD1Session } from "./session";

type Schema = typeof schema;

export type DatabaseClient = DrizzleD1Database<Schema>;

const clients = new WeakMap<D1Database, DatabaseClient>();
const { tables, tableNamesMap } = extractTablesRelationalConfig<ExtractTablesWithRelations<Schema>>(
  schema,
  createTableRelationsHelpers,
);
const relationalSchema = { fullSchema: schema, schema: tables, tableNamesMap };

export function createDatabaseClient(database: D1Database): DatabaseClient {
  const existing = clients.get(database);

  if (existing) {
    return existing;
  }

  const dialect = new SQLiteAsyncDialect();
  const session = new MeteredD1Session<Schema, ExtractTablesWithRelations<Schema>>(
    createMeteredDatabase(database),
    dialect,
    relationalSchema,
  );
  const client = new DrizzleD1Database("async", dialect, session, relationalSchema);

  clients.set(database, client);

  return client;
}
