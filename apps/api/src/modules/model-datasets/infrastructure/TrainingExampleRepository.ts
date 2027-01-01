import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { eq, inArray, sql, and, count, desc, gte } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { trainingExamples, conversation, project } from "~/infrastructure/database/schema";
import { keepValue, requiredColumn } from "~/infrastructure/database/sql";

export interface CreateTrainingExampleData {
  userId?: number;
  conversationId?: string;
  source: "chat" | "app";
  appName?: string;
  userPrompt: string;
  assistantResponse: string;
  systemPrompt?: string;
  modelUsed?: string;
  feedbackRating?: number;
  feedbackComment?: string;
  metadata?: Record<string, any>;
  qualityScore?: number;
  includeInTraining?: boolean;
  taskCategory?: string;
  difficultyLevel?: "easy" | "medium" | "hard" | "expert";
  languageCode?: string;
  userPromptTokens?: number;
  assistantResponseTokens?: number;
  responseTimeMs?: number;
  conversationTurn?: number;
  conversationContext?: {
    previousMessages?: Array<{
      role: "user" | "assistant";
      content: string;
      timestamp?: string;
    }>;
    totalTurns?: number;
    conversationStartTime?: string;
  };
  userSatisfactionSignals?: {
    timeOnPage?: number;
    scrollBehavior?: string;
    copyToClipboard?: boolean;
    followUpQuestions?: number;
    sessionDuration?: number;
  };
}

export interface WorkspaceTrainingExample {
  id: string;
  conversation_id: string;
  user_prompt: string;
  assistant_response: string;
  system_prompt: string | null;
  feedback_rating: number | null;
  quality_score: number | null;
  created_at: string;
}

export interface TrainingExampleFilters {
  userId?: number;
  conversationId?: string;
  source?: "chat" | "app";
  appName?: string;
  exported?: boolean;
  minFeedbackRating?: number;
  minQualityScore?: number;
  includeInTraining?: boolean;
  since?: Date;
  limit?: number;
  offset?: number;
  taskCategory?: string;
  difficultyLevel?: "easy" | "medium" | "hard" | "expert";
  languageCode?: string;
  minConversationTurn?: number;
  maxConversationTurn?: number;
  minResponseTime?: number;
  maxResponseTime?: number;
  minTokens?: number;
  maxTokens?: number;
}

export interface UpdateTrainingExampleData {
  feedback_rating?: number;
  feedback_comment?: string;
  quality_score?: number;
  include_in_training?: boolean;
}

type TrainingExampleRow = typeof trainingExamples.$inferSelect;

function matchesFilters(filters: TrainingExampleFilters) {
  return and(
    filters.userId === undefined ? undefined : eq(trainingExamples.user_id, filters.userId),
    filters.conversationId
      ? eq(trainingExamples.conversation_id, filters.conversationId)
      : undefined,
    filters.source ? eq(trainingExamples.source, filters.source) : undefined,
    filters.appName ? eq(trainingExamples.app_name, filters.appName) : undefined,
    filters.exported === undefined ? undefined : eq(trainingExamples.exported, filters.exported),
    filters.includeInTraining === undefined
      ? undefined
      : eq(trainingExamples.include_in_training, filters.includeInTraining),
    filters.minFeedbackRating === undefined
      ? undefined
      : gte(trainingExamples.feedback_rating, filters.minFeedbackRating),
    filters.minQualityScore === undefined
      ? undefined
      : gte(trainingExamples.quality_score, filters.minQualityScore),
    filters.since ? gte(trainingExamples.created_at, filters.since.toISOString()) : undefined,
  );
}

export class TrainingExampleRepository extends BaseRepository {
  async create(data: CreateTrainingExampleData): Promise<TrainingExampleRow> {
    const id = generateId();

    const result = await this.database
      .insert(trainingExamples)
      .values({
        id,
        user_id: data.userId || null,
        conversation_id: data.conversationId || null,
        source: data.source,
        app_name: data.appName || null,
        user_prompt: data.userPrompt,
        assistant_response: data.assistantResponse,
        system_prompt: data.systemPrompt || null,
        model_used: data.modelUsed || null,
        feedback_rating: data.feedbackRating || null,
        feedback_comment: data.feedbackComment || null,
        metadata: data.metadata ?? null,
        quality_score: data.qualityScore || null,
        include_in_training: data.includeInTraining ?? true,
        exported: false,
        task_category: data.taskCategory || null,
        difficulty_level: data.difficultyLevel || null,
        language_code: data.languageCode || "en",
        user_prompt_tokens: data.userPromptTokens || null,
        assistant_response_tokens: data.assistantResponseTokens || null,
        response_time_ms: data.responseTimeMs || null,
        conversation_turn: data.conversationTurn || 1,
        conversation_context: data.conversationContext ?? null,
        user_satisfaction_signals: data.userSatisfactionSignals ?? null,
        created_at: sql`datetime('now')`,
        updated_at: sql`datetime('now')`,
      })
      .returning()
      .get();

    return this.requireWrittenRow(result);
  }

  async findById(id: string): Promise<TrainingExampleRow | null> {
    return (
      (await this.database
        .select()
        .from(trainingExamples)
        .where(eq(trainingExamples.id, id))
        .get()) ?? null
    );
  }

  async findMany(filters: TrainingExampleFilters = {}): Promise<TrainingExampleRow[]> {
    const query = this.database
      .select()
      .from(trainingExamples)
      .where(matchesFilters(filters))
      .orderBy(desc(trainingExamples.created_at))
      .$dynamic();

    if (filters.limit) {
      query.limit(filters.limit);
    }

    if (filters.offset) {
      query.offset(filters.offset);
    }

    return query;
  }

  async listForWorkspace(filters: {
    workspaceId: string;
    projectId: string | null;
    minFeedbackRating: number | null;
    minQualityScore: number | null;
    since: string | null;
    limit: number;
  }): Promise<WorkspaceTrainingExample[]> {
    return this.database
      .select({
        id: trainingExamples.id,
        conversation_id: requiredColumn(trainingExamples.conversation_id),
        user_prompt: trainingExamples.user_prompt,
        assistant_response: trainingExamples.assistant_response,
        system_prompt: trainingExamples.system_prompt,
        feedback_rating: trainingExamples.feedback_rating,
        quality_score: trainingExamples.quality_score,
        created_at: trainingExamples.created_at,
      })
      .from(trainingExamples)
      .innerJoin(conversation, eq(conversation.id, trainingExamples.conversation_id))
      .innerJoin(project, eq(project.id, conversation.project_id))
      .where(
        and(
          eq(project.workspace_id, filters.workspaceId),
          eq(trainingExamples.include_in_training, true),
          filters.projectId ? eq(conversation.project_id, filters.projectId) : undefined,
          filters.minQualityScore === null
            ? undefined
            : gte(trainingExamples.quality_score, filters.minQualityScore),
          filters.since ? gte(trainingExamples.created_at, filters.since) : undefined,
        ),
      )
      .orderBy(desc(trainingExamples.created_at))
      .limit(filters.limit);
  }

  async markAsExported(ids: string[]): Promise<number> {
    if (ids.length === 0) {
      return 0;
    }

    const result = await this.database
      .update(trainingExamples)
      .set({
        exported: true,
        exported_at: sql`datetime('now')`,
        updated_at: keepValue(trainingExamples.updated_at),
      })
      .where(inArray(trainingExamples.id, ids));

    return result.meta.changes;
  }

  async updateIncludeInTraining(id: string, includeInTraining: boolean): Promise<boolean> {
    const result = await this.database
      .update(trainingExamples)
      .set({
        include_in_training: includeInTraining,
        updated_at: keepValue(trainingExamples.updated_at),
      })
      .where(eq(trainingExamples.id, id));

    return result.meta.changes > 0;
  }

  async updateQualityScore(id: string, qualityScore: number): Promise<boolean> {
    const result = await this.database
      .update(trainingExamples)
      .set({ quality_score: qualityScore, updated_at: keepValue(trainingExamples.updated_at) })
      .where(eq(trainingExamples.id, id));

    return result.meta.changes > 0;
  }

  async updateById(id: string, updates: UpdateTrainingExampleData): Promise<boolean> {
    if (!hasDefinedValue(updates)) {
      return false;
    }

    const result = await this.database
      .update(trainingExamples)
      .set({ ...updates, updated_at: keepValue(trainingExamples.updated_at) })
      .where(eq(trainingExamples.id, id));

    return result.meta.changes > 0;
  }

  async countByFilters(filters: TrainingExampleFilters = {}): Promise<number> {
    const result = await this.database
      .select({ count: count() })
      .from(trainingExamples)
      .where(matchesFilters(filters))
      .get();

    return result?.count ?? 0;
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.database.delete(trainingExamples).where(eq(trainingExamples.id, id));

    return result.meta.changes > 0;
  }
}
