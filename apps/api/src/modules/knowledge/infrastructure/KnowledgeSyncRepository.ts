import type {
  KnowledgeSyncCheckpoint,
  KnowledgeFeed,
  KnowledgeSyncKind,
  KnowledgeSyncResource,
} from "@ngriffin_uk/polychat-schemas";
import {
  type SQL,
  and,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  isNotNull,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  resource,
  sourceKnowledgeSync,
  project,
  providerConnection,
  resourceCollection,
  resourceGrant,
  scopedConfiguration,
} from "~/infrastructure/database/schema";
import { currentTimestamp, isSame, keepValue, isInList } from "~/infrastructure/database/sql";
import type { IEnv } from "~/types";

export interface KnowledgeSyncRecord {
  id: string;
  user_id: number;
  project_id: string | null;
  collection_id: string | null;
  kind: KnowledgeSyncKind;
  connection_id: string | null;
  recipe_id: string | null;
  integration_id: string | null;
  title: string;
  resources: string | null;
  feed: string | null;
  status: "active" | "paused";
  interval_minutes: number;
  cursor: number;
  generation: number;
  next_sync_at: string;
  last_successful_at: string | null;
  last_error: string | null;
  lease_token: string | null;
  lease_expires_at: string | null;
  checkpoint: string | null;
}

export type ConnectorKnowledgeSyncRecord = KnowledgeSyncRecord & {
  kind: "connector";
  connection_id: string;
  recipe_id: string;
  integration_id: string;
  resources: string;
};

export class KnowledgeSyncRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async get(id: string): Promise<KnowledgeSyncRecord | null> {
    return (
      (await this.database
        .select()
        .from(sourceKnowledgeSync)
        .where(eq(sourceKnowledgeSync.id, id))
        .get()) ?? null
    );
  }

  list(projectId: string): Promise<KnowledgeSyncRecord[]> {
    return this.database
      .select()
      .from(sourceKnowledgeSync)
      .where(eq(sourceKnowledgeSync.project_id, projectId))
      .orderBy(sourceKnowledgeSync.title);
  }

  listForLibrary(userId: number): Promise<KnowledgeSyncRecord[]> {
    return this.database
      .select()
      .from(sourceKnowledgeSync)
      .where(
        and(
          eq(sourceKnowledgeSync.user_id, userId),
          isNull(sourceKnowledgeSync.project_id),
          isNull(sourceKnowledgeSync.collection_id),
        ),
      )
      .orderBy(sourceKnowledgeSync.title);
  }

  listForCollection(collectionId: string): Promise<KnowledgeSyncRecord[]> {
    return this.database
      .select()
      .from(sourceKnowledgeSync)
      .where(eq(sourceKnowledgeSync.collection_id, collectionId))
      .orderBy(sourceKnowledgeSync.title);
  }

  async create(
    input: {
      id: string;
      userId: number;
      projectId: string | null;
      collectionId: string | null;
      title: string;
      intervalMinutes: number;
    } & (
      | {
          kind: "connector";
          connectionId: string;
          recipeId: string;
          integrationId: string;
          resources: KnowledgeSyncResource[];
        }
      | { kind: KnowledgeFeed["kind"]; feed: KnowledgeFeed }
    ),
  ): Promise<void> {
    const connector = input.kind === "connector" ? input : null;
    const feed = "feed" in input ? input.feed : null;

    await this.database.insert(sourceKnowledgeSync).values({
      id: input.id,
      user_id: input.userId,
      project_id: input.projectId,
      collection_id: input.collectionId,
      kind: input.kind,
      connection_id: connector?.connectionId ?? null,
      recipe_id: connector?.recipeId ?? null,
      integration_id: connector?.integrationId ?? null,
      title: input.title,
      resources: connector ? JSON.stringify(connector.resources) : null,
      feed: feed ? JSON.stringify(feed) : null,
      interval_minutes: input.intervalMinutes,
    });
  }

  async delete(id: string): Promise<void> {
    await this.database.delete(sourceKnowledgeSync).where(eq(sourceKnowledgeSync.id, id));
  }

  async completeFeedRun(sync: KnowledgeSyncRecord, token: string): Promise<boolean> {
    const result = await this.database
      .update(sourceKnowledgeSync)
      .set({
        generation: sql`${sourceKnowledgeSync.generation} + 1`,
        cursor: 0,
        next_sync_at: sql`datetime('now', '+' || ${sourceKnowledgeSync.interval_minutes} || ' minutes')`,
        last_successful_at: currentTimestamp,
        last_error: null,
      })
      .where(
        and(
          eq(sourceKnowledgeSync.id, sync.id),
          eq(sourceKnowledgeSync.generation, sync.generation),
          ne(sourceKnowledgeSync.kind, "connector"),
          eq(sourceKnowledgeSync.status, "active"),
          eq(sourceKnowledgeSync.lease_token, token),
          gte(sourceKnowledgeSync.lease_expires_at, currentTimestamp),
        ),
      );

    return result.meta.changes === 1;
  }

  async deferFeedRun(sync: KnowledgeSyncRecord, token: string): Promise<void> {
    await this.database
      .update(sourceKnowledgeSync)
      .set({
        next_sync_at: sql`datetime('now', '+' || ${sourceKnowledgeSync.interval_minutes} || ' minutes')`,
      })
      .where(
        and(
          eq(sourceKnowledgeSync.id, sync.id),
          ne(sourceKnowledgeSync.kind, "connector"),
          eq(sourceKnowledgeSync.lease_token, token),
        ),
      );
  }

  due(): Promise<KnowledgeSyncRecord[]> {
    return this.database
      .select()
      .from(sourceKnowledgeSync)
      .where(
        and(
          eq(sourceKnowledgeSync.status, "active"),
          lte(sourceKnowledgeSync.next_sync_at, currentTimestamp),
          or(
            isNull(sourceKnowledgeSync.lease_token),
            lt(sourceKnowledgeSync.lease_expires_at, currentTimestamp),
          ),
        ),
      )
      .orderBy(sourceKnowledgeSync.next_sync_at)
      .limit(50);
  }

  async claim(id: string, generation: number, token: string): Promise<boolean> {
    const result = await this.database
      .update(sourceKnowledgeSync)
      .set({ lease_token: token, lease_expires_at: sql`datetime('now', '+10 minutes')` })
      .where(
        and(
          eq(sourceKnowledgeSync.id, id),
          eq(sourceKnowledgeSync.generation, generation),
          eq(sourceKnowledgeSync.status, "active"),
          or(
            isNull(sourceKnowledgeSync.lease_token),
            lt(sourceKnowledgeSync.lease_expires_at, currentTimestamp),
          ),
        ),
      );

    return result.meta.changes === 1;
  }

  async release(id: string, token: string, error: string | null, pause = false): Promise<void> {
    await this.database
      .update(sourceKnowledgeSync)
      .set({
        lease_token: null,
        lease_expires_at: null,
        last_error: error,
        status: pause ? "paused" : undefined,
        generation: pause ? sql`${sourceKnowledgeSync.generation} + 1` : undefined,
      })
      .where(and(eq(sourceKnowledgeSync.id, id), eq(sourceKnowledgeSync.lease_token, token)));
  }

  async control(id: string, action: "pause" | "resume" | "refresh"): Promise<void> {
    await this.database
      .update(sourceKnowledgeSync)
      .set({
        status: action === "pause" ? "paused" : "active",
        generation: sql`${sourceKnowledgeSync.generation} + 1`,
        cursor: 0,
        checkpoint: null,
        next_sync_at: currentTimestamp,
        lease_token: null,
        lease_expires_at: null,
      })
      .where(eq(sourceKnowledgeSync.id, id));
  }

  private heldBy(sync: ConnectorKnowledgeSyncRecord, token: string): SQL | undefined {
    return and(
      eq(sourceKnowledgeSync.id, sync.id),
      eq(sourceKnowledgeSync.generation, sync.generation),
      eq(sourceKnowledgeSync.cursor, sync.cursor),
      eq(sourceKnowledgeSync.status, "active"),
      eq(sourceKnowledgeSync.lease_token, token),
      gte(sourceKnowledgeSync.lease_expires_at, currentTimestamp),
    );
  }

  private writeFence(sync: ConnectorKnowledgeSyncRecord, token: string): SQL | undefined {
    const connected = this.database
      .select({ found: sql`1` })
      .from(providerConnection)
      .where(
        and(
          eq(providerConnection.id, sourceKnowledgeSync.connection_id),
          eq(providerConnection.user_id, sourceKnowledgeSync.user_id),
          eq(providerConnection.status, "connected"),
        ),
      );
    const administersProject = this.database
      .select({ found: sql`1` })
      .from(project)
      .innerJoin(
        resourceGrant,
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, project.workspace_id),
        ),
      )
      .where(
        and(
          eq(project.id, sourceKnowledgeSync.project_id),
          eq(resourceGrant.user_id, sourceKnowledgeSync.user_id),
          inArray(resourceGrant.role, ["owner", "admin"]),
        ),
      );
    const recipeGranted = this.database
      .select({ found: sql`1` })
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.attached, true),
          eq(scopedConfiguration.project_id, sourceKnowledgeSync.project_id),
          eq(scopedConfiguration.target_kind, "recipe"),
          eq(scopedConfiguration.target_id, sourceKnowledgeSync.recipe_id),
          eq(scopedConfiguration.excluded, false),
        ),
      );
    const ownsNotebook = this.database
      .select({ found: sql`1` })
      .from(resourceCollection)
      .where(
        and(
          eq(resourceCollection.id, sourceKnowledgeSync.collection_id),
          eq(resourceCollection.collection_type, "conversation"),
          isNull(resourceCollection.project_id),
          eq(resourceCollection.owner_user_id, sourceKnowledgeSync.user_id),
        ),
      );

    return and(
      this.heldBy(sync, token),
      exists(connected),
      or(
        and(
          isNotNull(sourceKnowledgeSync.project_id),
          exists(administersProject),
          exists(recipeGranted),
        ),
        and(isNotNull(sourceKnowledgeSync.collection_id), exists(ownsNotebook)),
      ),
    );
  }

  async holdsWriteLease(sync: ConnectorKnowledgeSyncRecord, token: string): Promise<boolean> {
    const result = await this.database
      .update(sourceKnowledgeSync)
      .set({ lease_expires_at: sql`datetime('now', '+10 minutes')` })
      .where(this.writeFence(sync, token));

    return result.meta.changes === 1;
  }

  async saveCheckpoint(
    sync: ConnectorKnowledgeSyncRecord,
    token: string,
    checkpoint: KnowledgeSyncCheckpoint,
  ): Promise<boolean> {
    const result = await this.database
      .update(sourceKnowledgeSync)
      .set({
        checkpoint: JSON.stringify(checkpoint),
        last_error: null,
        lease_expires_at: sql`datetime('now', '+10 minutes')`,
      })
      .where(this.writeFence(sync, token));

    return result.meta.changes === 1;
  }

  async advanceResource(
    sync: ConnectorKnowledgeSyncRecord,
    token: string,
    resourceCount: number,
    checkpoint: KnowledgeSyncCheckpoint,
  ): Promise<boolean> {
    const last = sync.cursor + 1 >= resourceCount;
    const result = await this.database
      .update(sourceKnowledgeSync)
      .set({
        cursor: last ? 0 : sync.cursor + 1,
        generation: sql`${sourceKnowledgeSync.generation} + ${last ? 1 : 0}`,
        checkpoint: JSON.stringify(checkpoint),
        next_sync_at: last
          ? sql`datetime('now', '+' || ${sourceKnowledgeSync.interval_minutes} || ' minutes')`
          : currentTimestamp,
        last_successful_at: last ? currentTimestamp : undefined,
        last_error: null,
        lease_expires_at: sql`datetime('now', '+10 minutes')`,
      })
      .where(this.writeFence(sync, token));

    return result.meta.changes === 1;
  }

  async markItemsSeen(
    sync: ConnectorKnowledgeSyncRecord,
    pass: number,
    sourceIds: readonly string[],
  ): Promise<void> {
    if (sourceIds.length === 0) {
      return;
    }

    await this.database
      .update(resource)
      .set({
        metadata: sql`json_set(${resource.metadata}, '$.syncPass', ${pass})`,
        updated_at: keepValue(resource.updated_at),
      })
      .where(
        and(
          eq(resource.resource_type, "source"),
          isInList(resource.id, sourceIds),
          sql`json_extract(${resource.metadata}, '$.syncId') = ${sync.id}`,
          eq(resource.created_by_user_id, sync.user_id),
        ),
      );
  }

  async archiveUnseen(
    sync: ConnectorKnowledgeSyncRecord,
    resourceId: string,
    pass: number,
  ): Promise<number> {
    const result = await this.database
      .update(resource)
      .set({ status: "archived" })
      .where(
        and(
          eq(resource.resource_type, "source"),
          ne(resource.status, "archived"),
          sql`json_extract(${resource.metadata}, '$.syncId') = ${sync.id}`,
          sql`json_extract(${resource.metadata}, '$.syncResource') = ${resourceId}`,
          sql`json_extract(${resource.metadata}, '$.syncPass') IS NOT ${pass}`,
          eq(resource.created_by_user_id, sync.user_id),
        ),
      );

    return result.meta.changes;
  }

  async markUnavailable(
    sync: ConnectorKnowledgeSyncRecord,
    token: string,
    sourceId: string,
  ): Promise<void> {
    await this.database
      .update(resource)
      .set({ status: "archived" })
      .where(
        and(
          eq(resource.resource_type, "source"),
          eq(resource.id, sourceId),
          isSame(resource.project_id, sync.project_id),
          eq(resource.created_by_user_id, sync.user_id),
          eq(resource.connection_id, sync.connection_id),
          exists(
            this.database
              .select({ found: sql`1` })
              .from(sourceKnowledgeSync)
              .where(this.heldBy(sync, token)),
          ),
        ),
      );
  }
}
