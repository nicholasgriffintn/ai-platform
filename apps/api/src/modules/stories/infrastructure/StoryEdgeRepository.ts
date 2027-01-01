import type { StoryEdgeKind } from "@ngriffin_uk/polychat-schemas";
import { desc, eq, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { storyEdge } from "~/infrastructure/database/schema";
import { excluded } from "~/infrastructure/database/sql";

export interface StoryEdgeRecord {
  from_story_id: string;
  to_story_id: string;
  kind: StoryEdgeKind;
  score: number;
}

export interface StoryEdgeInsert {
  fromStoryId: string;
  toStoryId: string;
  kind: StoryEdgeKind;
  score: number;
  createdBy: "vector" | "entity" | "model";
  createdAt: string;
}

export class StoryEdgeRepository extends BaseRepository {
  async listFrom(storyId: string, limit: number): Promise<StoryEdgeRecord[]> {
    return this.database
      .select({
        from_story_id: storyEdge.from_story_id,
        to_story_id: storyEdge.to_story_id,
        kind: storyEdge.kind,
        score: storyEdge.score,
      })
      .from(storyEdge)
      .where(eq(storyEdge.from_story_id, storyId))
      .orderBy(desc(storyEdge.score))
      .limit(limit);
  }

  async upsertMany(edges: readonly StoryEdgeInsert[]): Promise<void> {
    await this.executeStatements(
      edges.map((edge) =>
        this.database
          .insert(storyEdge)
          .values({
            from_story_id: edge.fromStoryId,
            to_story_id: edge.toStoryId,
            kind: edge.kind,
            score: edge.score,
            created_by: edge.createdBy,
            created_at: edge.createdAt,
          })
          .onConflictDoUpdate({
            target: [storyEdge.from_story_id, storyEdge.to_story_id],
            set: {
              kind: excluded(storyEdge.kind),
              score: sql`MAX(${storyEdge.score}, ${excluded(storyEdge.score)})`,
            },
          }),
      ),
    );
  }
}
