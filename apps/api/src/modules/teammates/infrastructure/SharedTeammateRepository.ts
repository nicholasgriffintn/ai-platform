import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { agentModeSchema, skillIdSchema } from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonArrayColumn, safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { and, count, desc, eq, inArray, isNotNull, sql, like, or, type SQL } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type Teammate,
  type TeammateInstall,
  type TeammateRating,
  type SharedTeammate,
  teammates,
  template,
  user,
  userResourceState,
} from "~/infrastructure/database/schema";
import { keepValue, requiredColumn, typedColumn } from "~/infrastructure/database/sql";
import {
  sharedTeammateColumns,
  teammateInstallColumns,
  teammateRatingColumns,
  teammateColumns,
} from "~/infrastructure/database/teammateStorage";

const logger = getLogger({ prefix: "repositories/SharedTeammateRepository" });

export interface SharedTeammateWithAuthor extends SharedTeammate {
  author_name: string;
  author_avatar_url: string | null;
}

export interface CreateSharedTeammateParams {
  teammateId: string;
  name: string;
  description?: string;
  avatarUrl?: string;
  category?: string;
  tags?: string[];
}

export interface SharedTeammateFilters {
  category?: string;
  tags?: string[];
  search?: string;
  featured?: boolean;
  limit?: number;
  offset?: number;
  sortBy?: "recent" | "popular" | "rating";
}

export type SharedTeammateChanges = Partial<
  Pick<SharedTeammate, "name" | "description" | "avatar_url" | "category">
> & { tags?: string[] };

const isPublication = eq(template.kind, "teammate_publication");
const publicationWithAuthorColumns = {
  ...sharedTeammateColumns,
  author_name: requiredColumn(user.name),
  author_avatar_url: user.avatar_url,
};
const publicationOrder = {
  recent: [desc(template.created_at)],
  popular: [desc(template.usage_count), desc(template.created_at)],
  rating: [
    desc(sql`CAST(${template.rating_average} AS REAL)`),
    desc(template.rating_count),
    desc(template.created_at),
  ],
};

export class SharedTeammateRepository extends BaseRepository {
  public async shareTeammate(
    userId: number,
    params: CreateSharedTeammateParams,
  ): Promise<SharedTeammate> {
    const teammate = await this.database
      .select(teammateColumns)
      .from(teammates)
      .where(and(eq(teammates.id, params.teammateId), eq(teammates.user_id, userId)))
      .get();

    if (!teammate) {
      throw new AssistantError("Teammate not found or unauthorized", ErrorType.NOT_FOUND);
    }

    const existingShared = await this.getSharedTeammateByTeammateId(params.teammateId);

    if (existingShared) {
      throw new AssistantError("Teammate is already shared", ErrorType.CONFLICT_ERROR);
    }

    const id = generateId();
    const templateData = {
      name: teammate.name,
      description: teammate.description,
      avatar_url: teammate.avatar_url,
      servers: teammate.servers ? safeParseJson(teammate.servers) : [],
      model: teammate.model,
      temperature: teammate.temperature,
      max_steps: teammate.max_steps,
      system_prompt: teammate.system_prompt,
      few_shot_examples: teammate.few_shot_examples
        ? safeParseJson(teammate.few_shot_examples)
        : [],
      enabled_tools: teammate.enabled_tools ? safeParseJson(teammate.enabled_tools) : [],
      skill_ids: parseJsonArrayColumn(teammate.skill_ids, skillIdSchema) ?? [],
      mode: teammate.mode,
    };

    await this.database.insert(template).values({
      id: generateId(),
      publication_id: id,
      kind: "teammate_publication",
      source_teammate_id: params.teammateId,
      created_by_user_id: userId,
      name: params.name,
      description: params.description || "",
      avatar_url: params.avatarUrl || null,
      category: params.category || null,
      tags: params.tags ?? null,
      configuration: templateData,
    });

    const now = new Date().toISOString();

    return {
      id,
      teammate_id: params.teammateId,
      user_id: userId,
      name: params.name,
      description: params.description || "",
      avatar_url: params.avatarUrl || null,
      category: params.category || null,
      tags: params.tags ? JSON.stringify(params.tags) : null,
      is_featured: false,
      is_public: true,
      usage_count: 0,
      rating_count: 0,
      rating_average: "0",
      template_data: JSON.stringify(templateData),
      created_at: now,
      updated_at: now,
    };
  }

  public async getSharedTeammates(
    filters: SharedTeammateFilters = {},
  ): Promise<SharedTeammateWithAuthor[]> {
    return this.listPublications(filters, eq(template.is_public, true));
  }

  private async listPublications(
    filters: SharedTeammateFilters,
    visibility?: SQL,
  ): Promise<SharedTeammateWithAuthor[]> {
    const search = `%${filters.search}%`;

    const publications = this.database
      .select(publicationWithAuthorColumns)
      .from(template)
      .innerJoin(user, eq(template.created_by_user_id, user.id))
      .where(
        and(
          isPublication,
          visibility,
          filters.category ? eq(template.category, filters.category) : undefined,
          filters.featured ? eq(template.is_featured, true) : undefined,
          filters.search
            ? or(like(template.name, search), like(template.description, search))
            : undefined,
          filters.tags?.length
            ? or(...filters.tags.map((tag) => like(template.tags, `%"${tag}"%`)))
            : undefined,
        ),
      )
      .orderBy(...publicationOrder[filters.sortBy ?? "recent"]);

    return filters.limit
      ? publications.limit(filters.limit).offset(filters.offset ?? 0)
      : publications;
  }

  public async getFeaturedTeammates(limit = 10): Promise<SharedTeammateWithAuthor[]> {
    return this.getSharedTeammates({ featured: true, limit, sortBy: "popular" });
  }

  public async getSharedTeammateById(id: string): Promise<SharedTeammateWithAuthor | null> {
    return (
      (await this.database
        .select(publicationWithAuthorColumns)
        .from(template)
        .innerJoin(user, eq(template.created_by_user_id, user.id))
        .where(and(isPublication, eq(template.publication_id, id)))
        .get()) ?? null
    );
  }

  public async getSharedTeammateByTeammateId(teammateId: string): Promise<SharedTeammate | null> {
    return (
      (await this.database
        .select(sharedTeammateColumns)
        .from(template)
        .where(and(isPublication, eq(template.source_teammate_id, teammateId)))
        .get()) ?? null
    );
  }

  public async getAllSharedTeammatesForAdmin(
    filters: SharedTeammateFilters = {},
  ): Promise<SharedTeammateWithAuthor[]> {
    return this.listPublications(filters);
  }

  public async installTeammate(
    userId: number,
    sharedTeammateId: string,
  ): Promise<{ teammate: Teammate; install: TeammateInstall }> {
    const sharedTeammate = await this.getSharedTeammateById(sharedTeammateId);

    if (!sharedTeammate) {
      throw new AssistantError("Shared teammate not found", ErrorType.NOT_FOUND);
    }

    const existingInstall = await this.database
      .select(teammateInstallColumns)
      .from(userResourceState)
      .where(
        and(
          eq(userResourceState.resource_type, "teammate_install"),
          eq(userResourceState.publication_id, sharedTeammateId),
          eq(userResourceState.user_id, userId),
        ),
      )
      .get();

    if (existingInstall) {
      throw new AssistantError("Teammate already installed", ErrorType.CONFLICT_ERROR);
    }

    if (!sharedTeammate.template_data) {
      throw new AssistantError("Template data not found", ErrorType.NOT_FOUND);
    }

    const templateData = safeParseJson(sharedTeammate.template_data);

    if (!templateData) {
      logger.error("Error parsing template data:", { error: "" }, sharedTeammate.template_data);
      throw new AssistantError("Error parsing template data", ErrorType.PARAMS_ERROR);
    }

    const teammateId = generateId();
    const installId = generateId();
    const installedSkillIds = parseJsonArrayColumn(templateData.skill_ids, skillIdSchema) ?? [];
    const installedMode = agentModeSchema.safeParse(templateData.mode).data ?? null;

    await this.database.batch([
      this.database.insert(teammates).values({
        id: teammateId,
        user_id: userId,
        owner_scope_type: "user",
        owner_scope_id: String(userId),
        name: templateData.name,
        description: templateData.description,
        avatar_url: templateData.avatar_url,
        servers: templateData.servers,
        model: templateData.model,
        temperature: templateData.temperature,
        max_steps: templateData.max_steps,
        system_prompt: templateData.system_prompt,
        few_shot_examples: templateData.few_shot_examples,
        enabled_tools: templateData.enabled_tools ?? [],
        skill_ids: installedSkillIds,
        mode: installedMode,
      }),

      this.database.insert(userResourceState).values({
        resource_type: "teammate_install",
        id: installId,
        publication_id: sharedTeammateId,
        user_id: userId,
        teammate_id: teammateId,
      }),

      this.database
        .update(template)
        .set({
          usage_count: sql`${template.usage_count} + 1`,
          updated_at: keepValue(template.updated_at),
        })
        .where(and(isPublication, eq(template.publication_id, sharedTeammateId))),
    ]);

    const now = new Date().toISOString();
    const teammate: Teammate = {
      id: teammateId,
      user_id: userId,
      owner_scope_type: "user",
      owner_scope_id: String(userId),
      derived_from_teammate_id: null,
      kind: "colleague",
      workspace_default: false,
      name: templateData.name,
      description: templateData.description,
      avatar_url: templateData.avatar_url,
      character_id: null,
      servers: JSON.stringify(templateData.servers),
      model: templateData.model,
      temperature: templateData.temperature,
      max_steps: templateData.max_steps,
      system_prompt: templateData.system_prompt,
      few_shot_examples: JSON.stringify(templateData.few_shot_examples),
      enabled_tools: JSON.stringify(templateData.enabled_tools ?? []),
      skill_ids: JSON.stringify(installedSkillIds),
      mode: installedMode,
      created_at: now,
      updated_at: now,
    };

    const install: TeammateInstall = {
      id: installId,
      shared_teammate_id: sharedTeammateId,
      user_id: userId,
      teammate_id: teammateId,
      created_at: now,
    };

    return { teammate, install };
  }

  public async getInstallByTeammateId(
    userId: number,
    teammateId: string,
  ): Promise<TeammateInstall | null> {
    return (
      (await this.database
        .select(teammateInstallColumns)
        .from(userResourceState)
        .where(
          and(
            eq(userResourceState.resource_type, "teammate_install"),
            eq(userResourceState.teammate_id, teammateId),
            eq(userResourceState.user_id, userId),
          ),
        )
        .get()) ?? null
    );
  }

  public async uninstallTeammate(userId: number, teammateId: string): Promise<void> {
    const install = await this.database
      .select(teammateInstallColumns)
      .from(userResourceState)
      .where(
        and(
          eq(userResourceState.resource_type, "teammate_install"),
          eq(userResourceState.teammate_id, teammateId),
          eq(userResourceState.user_id, userId),
        ),
      )
      .get();

    if (!install) {
      throw new AssistantError("Teammate not installed by user", ErrorType.NOT_FOUND);
    }

    const sharedTeammate = await this.database
      .select(sharedTeammateColumns)
      .from(template)
      .where(and(isPublication, eq(template.publication_id, install.shared_teammate_id)))
      .get();

    if (!sharedTeammate) {
      throw new AssistantError("Shared teammate not found", ErrorType.NOT_FOUND);
    }

    await this.database.batch([
      this.database
        .delete(userResourceState)
        .where(
          and(
            eq(userResourceState.resource_type, "teammate_install"),
            eq(userResourceState.id, install.id),
          ),
        ),
      this.database
        .update(template)
        .set({
          usage_count: sql`${template.usage_count} - changes()`,
          updated_at: keepValue(template.updated_at),
        })
        .where(and(isPublication, eq(template.publication_id, sharedTeammate.id))),
    ]);
  }

  public async rateTeammate(
    userId: number,
    sharedTeammateId: string,
    rating: number,
    review?: string,
  ): Promise<TeammateRating> {
    if (rating < 1 || rating > 5) {
      throw new AssistantError("Rating must be between 1 and 5", ErrorType.PARAMS_ERROR);
    }

    const sharedTeammate = await this.getSharedTeammateById(sharedTeammateId);

    if (!sharedTeammate) {
      throw new AssistantError("Shared teammate not found", ErrorType.NOT_FOUND);
    }

    const isRating = and(
      eq(userResourceState.resource_type, "teammate_rating"),
      eq(userResourceState.publication_id, sharedTeammateId),
    );
    const existingRating = await this.database
      .select(teammateRatingColumns)
      .from(userResourceState)
      .where(and(isRating, eq(userResourceState.user_id, userId)))
      .get();

    const id = existingRating?.id || generateId();
    const now = new Date().toISOString();

    const saveRating = existingRating
      ? this.database
          .update(userResourceState)
          .set({ rating, note: review || null, updated_at: now })
          .where(
            and(
              eq(userResourceState.resource_type, "teammate_rating"),
              eq(userResourceState.id, id),
            ),
          )
      : this.database.insert(userResourceState).values({
          resource_type: "teammate_rating",
          id,
          publication_id: sharedTeammateId,
          user_id: userId,
          rating,
          note: review || null,
        });

    await this.database.batch([
      saveRating,
      this.database
        .update(template)
        .set({
          rating_count: sql`${this.database
            .select({ value: count() })
            .from(userResourceState)
            .where(isRating)}`,
          rating_average: sql`${this.database
            .select({
              value: sql`printf('%.1f', COALESCE(AVG(${userResourceState.rating}), 0))`,
            })
            .from(userResourceState)
            .where(isRating)}`,
          updated_at: keepValue(template.updated_at),
        })
        .where(and(isPublication, eq(template.publication_id, sharedTeammateId))),
    ]);

    return {
      id,
      shared_teammate_id: sharedTeammateId,
      user_id: userId,
      rating,
      review: review || null,
      created_at: existingRating?.created_at || now,
      updated_at: now,
    };
  }

  public async getTeammateRatings(
    sharedTeammateId: string,
    limit = 10,
  ): Promise<(TeammateRating & { author_name: string })[]> {
    return this.database
      .select({ ...teammateRatingColumns, author_name: requiredColumn(user.name) })
      .from(userResourceState)
      .innerJoin(user, eq(userResourceState.user_id, user.id))
      .where(
        and(
          eq(userResourceState.resource_type, "teammate_rating"),
          eq(userResourceState.publication_id, sharedTeammateId),
        ),
      )
      .orderBy(desc(userResourceState.created_at))
      .limit(limit);
  }

  public async updateSharedTeammate(
    userId: number,
    sharedTeammateId: string,
    updates: SharedTeammateChanges,
  ): Promise<void> {
    const sharedTeammate = await this.database
      .select({ id: template.id })
      .from(template)
      .where(
        and(
          isPublication,
          eq(template.publication_id, sharedTeammateId),
          eq(template.created_by_user_id, userId),
        ),
      )
      .get();

    if (!sharedTeammate) {
      throw new AssistantError("Shared teammate not found or unauthorized", ErrorType.NOT_FOUND);
    }

    if (!hasDefinedValue(updates)) {
      return;
    }

    await this.database
      .update(template)
      .set({
        name: updates.name,
        description: updates.description,
        avatar_url: updates.avatar_url,
        category: updates.category,
        tags: updates.tags,
      })
      .where(
        and(
          isPublication,
          eq(template.publication_id, sharedTeammateId),
          eq(template.created_by_user_id, userId),
        ),
      );
  }

  public async deleteSharedTeammate(userId: number, sharedTeammateId: string): Promise<void> {
    const sharedTeammate = await this.database
      .select({ id: template.id })
      .from(template)
      .where(
        and(
          isPublication,
          eq(template.publication_id, sharedTeammateId),
          eq(template.created_by_user_id, userId),
        ),
      )
      .get();

    if (!sharedTeammate) {
      throw new AssistantError("Shared teammate not found or unauthorized", ErrorType.NOT_FOUND);
    }

    await this.database.batch([
      this.database
        .delete(userResourceState)
        .where(
          and(
            inArray(userResourceState.resource_type, ["teammate_rating", "teammate_install"]),
            eq(userResourceState.publication_id, sharedTeammateId),
          ),
        ),
      this.database
        .delete(template)
        .where(
          and(
            isPublication,
            eq(template.publication_id, sharedTeammateId),
            eq(template.created_by_user_id, userId),
          ),
        ),
    ]);
  }

  public async setFeatured(sharedTeammateId: string, featured: boolean): Promise<void> {
    await this.database
      .update(template)
      .set({ is_featured: featured })
      .where(and(isPublication, eq(template.publication_id, sharedTeammateId)));
  }

  public async moderateTeammate(sharedTeammateId: string, isPublic: boolean): Promise<void> {
    await this.database
      .update(template)
      .set({ is_public: isPublic })
      .where(and(isPublication, eq(template.publication_id, sharedTeammateId)));
  }

  public async getCategories(): Promise<string[]> {
    const results = await this.database
      .selectDistinct({ category: requiredColumn(template.category) })
      .from(template)
      .where(and(isPublication, isNotNull(template.category), eq(template.is_public, true)))
      .orderBy(template.category);

    return results.map((r) => r.category);
  }

  public async getPopularTags(limit = 20): Promise<string[]> {
    const results = await this.database
      .select({ tags: typedColumn<string>(template.tags) })
      .from(template)
      .where(and(isPublication, isNotNull(template.tags), eq(template.is_public, true)));

    const tagCounts: Record<string, number> = {};

    for (const result of results) {
      try {
        const tags = safeParseJson(result.tags) as string[];

        for (const tag of tags) {
          tagCounts[tag] = (tagCounts[tag] || 0) + 1;
        }
      } catch {
        logger.error("Error parsing tags:", { error: "", tags: result.tags });
      }
    }

    return Object.entries(tagCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, limit)
      .map(([tag]) => tag);
  }
}

export type { SharedTeammate, TeammateInstall, TeammateRating };
