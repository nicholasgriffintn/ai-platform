import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, desc, eq, count, gt, ne, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { synthesisColumns } from "~/infrastructure/database/resource-storage";
import { type MemorySynthesis, resource } from "~/infrastructure/database/schema";

export interface CreateMemorySynthesisParams {
  user_id: number;
  synthesis_text: string;
  memory_ids?: string[];
  memory_count?: number;
  tokens_used?: number;
  namespace?: string;
  synthesis_version?: number;
}

export class MemorySynthesisRepository extends BaseRepository {
  public async createSynthesis(
    params: CreateMemorySynthesisParams,
  ): Promise<MemorySynthesis | null> {
    const id = generateId();

    return (
      (await this.database
        .insert(resource)
        .values({
          id,
          resource_type: "synthesis",
          scope_type: "personal",
          scope_id: String(params.user_id),
          created_by_user_id: params.user_id,
          content: params.synthesis_text,
          memory_ids: params.memory_ids ? JSON.stringify(params.memory_ids) : null,
          memory_count: params.memory_count ?? 0,
          tokens_used: params.tokens_used ?? null,
          namespace: params.namespace ?? "global",
          revision: params.synthesis_version ?? 1,
          is_active: true,
          superseded_by: null,
        })
        .returning(synthesisColumns)
        .get()) ?? null
    );
  }

  public async getActiveSynthesis(
    userId: number,
    namespace = "global",
  ): Promise<MemorySynthesis | null> {
    const result =
      (await this.database
        .select(synthesisColumns)
        .from(resource)
        .where(
          and(
            eq(resource.resource_type, "synthesis"),
            eq(resource.created_by_user_id, userId),
            eq(resource.namespace, namespace),
            eq(resource.is_active, true),
          ),
        )
        .orderBy(desc(resource.created_at))
        .limit(1)
        .get()) ?? null;

    return result;
  }

  public async getSynthesisById(synthesisId: string): Promise<MemorySynthesis | null> {
    return (
      (await this.database
        .select(synthesisColumns)
        .from(resource)
        .where(and(eq(resource.resource_type, "synthesis"), eq(resource.id, synthesisId)))
        .get()) ?? null
    );
  }

  public async getSynthesesByUserId(
    userId: number,
    namespace?: string,
    limit = 10,
  ): Promise<MemorySynthesis[]> {
    return this.database
      .select(synthesisColumns)
      .from(resource)
      .where(
        and(
          eq(resource.resource_type, "synthesis"),
          eq(resource.created_by_user_id, userId),
          namespace ? eq(resource.namespace, namespace) : undefined,
        ),
      )
      .orderBy(desc(resource.created_at))
      .limit(limit);
  }

  public async supersedeSynthesis(
    oldSynthesisId: string,
    newSynthesisId: string,
  ): Promise<boolean> {
    await this.database
      .update(resource)
      .set({ is_active: false, superseded_by: newSynthesisId })
      .where(and(eq(resource.resource_type, "synthesis"), eq(resource.id, oldSynthesisId)));

    return true;
  }

  public async deleteSynthesis(synthesisId: string): Promise<boolean> {
    await this.database
      .delete(resource)
      .where(and(eq(resource.resource_type, "synthesis"), eq(resource.id, synthesisId)));

    return true;
  }

  public async countMemoriesSince(
    userId: number,
    since?: string,
    namespace = "global",
  ): Promise<number> {
    const result = await this.database
      .select({ count: count() })
      .from(resource)
      .where(
        and(
          eq(resource.resource_type, "source"),
          eq(resource.created_by_user_id, userId),
          eq(resource.kind, "memory"),
          ne(resource.status, "archived"),
          sql`COALESCE(json_extract(${resource.metadata}, '$.namespace'), 'global') = ${namespace}`,
          since ? gt(resource.created_at, since) : undefined,
        ),
      )
      .get();

    return result?.count || 0;
  }
}
