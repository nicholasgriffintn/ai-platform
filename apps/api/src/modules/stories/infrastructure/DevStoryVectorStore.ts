import { cosineSimilarity } from "@ngriffin_uk/polychat-utility-core";
import { and, between, eq, sql } from "drizzle-orm";
import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { createDatabaseClient, type DatabaseClient } from "~/infrastructure/database/client";
import type { IEnv } from "~/types";

import type { StoryVectorStore, VectorMetadata, VectorStoreMatch } from "./StoryVectorStore";

const devStoryVector = sqliteTable(
  "dev_story_vector",
  {
    namespace: text().notNull(),
    id: text().notNull(),
    vector_values: text({ mode: "json" }).$type<readonly number[]>().notNull(),
    published_at: integer(),
    metadata: text({ mode: "json" }).$type<VectorMetadata>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.namespace, table.id] })],
);

const CREATE_TABLE = sql`CREATE TABLE IF NOT EXISTS dev_story_vector (
  namespace TEXT NOT NULL,
  id TEXT NOT NULL,
  vector_values TEXT NOT NULL,
  published_at INTEGER,
  metadata TEXT NOT NULL,
  PRIMARY KEY (namespace, id)
)`;

export class DevStoryVectorStore implements StoryVectorStore {
  private readonly database: DatabaseClient;
  private ready: Promise<unknown> | null = null;

  constructor(
    env: IEnv,
    private readonly namespace: string,
  ) {
    this.database = createDatabaseClient(env.DB);
  }

  private isVector(id: string) {
    return and(eq(devStoryVector.namespace, this.namespace), eq(devStoryVector.id, id));
  }

  async remove(id: string): Promise<void> {
    await this.ensureTable();
    await this.database.delete(devStoryVector).where(this.isVector(id));
  }

  async clear(): Promise<void> {
    await this.ensureTable();
    await this.database.delete(devStoryVector).where(eq(devStoryVector.namespace, this.namespace));
  }

  private ensureTable(): Promise<unknown> {
    this.ready ??= this.database.run(CREATE_TABLE);

    return this.ready;
  }

  async query(
    vector: readonly number[],
    topK: number,
    window?: { since: number; until: number },
  ): Promise<VectorStoreMatch[]> {
    await this.ensureTable();

    const rows = await this.database
      .select()
      .from(devStoryVector)
      .where(
        and(
          eq(devStoryVector.namespace, this.namespace),
          window ? between(devStoryVector.published_at, window.since, window.until) : undefined,
        ),
      );

    return rows
      .map((row) => ({
        id: row.id,
        score: cosineSimilarity(vector, row.vector_values),
        metadata: row.metadata,
      }))
      .sort((left, right) => right.score - left.score)
      .slice(0, topK);
  }

  async upsert(id: string, values: readonly number[], metadata: VectorMetadata): Promise<void> {
    await this.ensureTable();
    const vector = {
      vector_values: values,
      published_at: typeof metadata.publishedAt === "number" ? metadata.publishedAt : null,
      metadata,
    };

    await this.database
      .insert(devStoryVector)
      .values({ namespace: this.namespace, id, ...vector })
      .onConflictDoUpdate({
        target: [devStoryVector.namespace, devStoryVector.id],
        set: vector,
      });
  }

  async get(id: string): Promise<number[] | null> {
    await this.ensureTable();

    const row = await this.database
      .select({ values: devStoryVector.vector_values })
      .from(devStoryVector)
      .where(this.isVector(id))
      .get();

    return row ? [...row.values] : null;
  }
}
