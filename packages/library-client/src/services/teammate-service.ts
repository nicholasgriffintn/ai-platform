import {
  teammateComputerActionResponseSchema,
  teammateComputerSchema,
  teammateComputerTakeoverResponseSchema,
  type TeammateResponse,
  type CreateTeammateInput,
  type HireTeammateInput,
  type SharedTeammateSummary,
  type UpdateTeammateInput,
  type TeammateConnectionGrant,
  type TeammateConnectionGrantListResponse,
  type UpsertTeammateConnectionGrant,
  type TeammateAutonomyLevel,
  type TeammateContext,
  type TeammateContextScope,
  type TeammateContextStatus,
  type TeammateComputer,
  type TeammateComputerAction,
  type MemoryDocument,
  type UpdateMemoryDocumentInput,
  type RecordTeammateFeedbackInput,
  type CreateTeammateGroupInput,
  type TeammateGroup,
  type TeammateRosterEntry,
  type SpendLedger,
} from "@ngriffin_uk/polychat-schemas";

import { actOnEnvironment, readEnvironmentOfKind } from "../environments.js";
import { listApiItems, requestApi } from "../openapi-client.js";

export interface SharedTeammateFilters {
  category?: string;
  tags?: string[];
  search?: string;
  featured?: boolean;
  limit?: number;
  offset?: number;
  sort_by?: "recent" | "popular" | "rating";
  teammate_id?: string;
}

function toTeammatePayload(data: CreateTeammateInput | UpdateTeammateInput) {
  return {
    description: data.description,
    avatar_url: data.avatar_url || undefined,
    servers: data.servers,
    model: data.model,
    temperature: data.temperature,
    max_steps: data.max_steps,
    system_prompt: data.system_prompt,
    few_shot_examples: data.few_shot_examples,
    enabled_tools: data.enabled_tools,
    skill_ids: data.skill_ids,
    mode: data.mode,
    kind: data.kind,
    workspace_default: data.workspace_default,
  };
}

function listMarketplace({ featured, ...filters }: SharedTeammateFilters = {}) {
  return requestApi("get", "/teammates/marketplace", {
    query: { ...filters, featured: featured ? "true" : undefined },
  });
}

export class TeammateService {
  getTeammate(teammateId: string): Promise<TeammateResponse> {
    return requestApi("get", "/teammates/{teammate_id}", { path: { teammate_id: teammateId } });
  }

  listTeammateContexts(teammateId: string): Promise<TeammateContext[]> {
    return listApiItems("/teammates/{teammate_id}/contexts", { path: { teammate_id: teammateId } });
  }

  ensureTeammateContext(teammateId: string, scope: TeammateContextScope): Promise<TeammateContext> {
    return requestApi("post", "/teammates/{teammate_id}/contexts", {
      path: { teammate_id: teammateId },
      body: { scope },
    });
  }

  updateTeammateContextAutonomy(
    contextId: string,
    autonomyLevel: TeammateAutonomyLevel,
  ): Promise<TeammateContext> {
    return requestApi("patch", "/teammates/contexts/{context_id}", {
      path: { context_id: contextId },
      body: { autonomyLevel },
    });
  }

  updateTeammateContextStatus(
    contextId: string,
    status: TeammateContextStatus,
  ): Promise<TeammateContext> {
    return requestApi("patch", "/teammates/contexts/{context_id}", {
      path: { context_id: contextId },
      body: { status },
    });
  }

  updateTeammateContextPause(
    contextId: string,
    pausedUntil: string | null,
  ): Promise<TeammateContext> {
    return requestApi("patch", "/teammates/contexts/{context_id}", {
      path: { context_id: contextId },
      body: { pausedUntil },
    });
  }

  updateTeammateContextBudget(
    contextId: string,
    monthlyCreditCapMicros: number | null,
  ): Promise<TeammateContext> {
    return requestApi("patch", "/teammates/contexts/{context_id}", {
      path: { context_id: contextId },
      body: { monthlyCreditCapMicros },
    });
  }

  getTeammateContextSpend(contextId: string): Promise<SpendLedger> {
    return requestApi("get", "/teammates/contexts/{context_id}/spend", {
      path: { context_id: contextId },
    });
  }

  listTeammateConnectionGrants(contextId: string): Promise<TeammateConnectionGrantListResponse> {
    return requestApi("get", "/teammates/contexts/{context_id}/connections", {
      path: { context_id: contextId },
    });
  }

  upsertTeammateConnectionGrant(
    contextId: string,
    input: UpsertTeammateConnectionGrant,
  ): Promise<TeammateConnectionGrant> {
    return requestApi("patch", "/teammates/contexts/{context_id}/connections", {
      path: { context_id: contextId },
      body: input,
    });
  }

  async getTeammateContextMemory(contextId: string): Promise<MemoryDocument> {
    const page = await requestApi("get", "/memory/documents", {
      query: { teammate_context_id: contextId },
    });
    const document = page.data.find((candidate) => "content" in candidate);

    if (!document) {
      throw new Error("Failed to load teammate memory");
    }

    return document;
  }

  async updateTeammateContextMemory(
    contextId: string,
    input: Pick<UpdateMemoryDocumentInput, "content" | "changeNote" | "expectedRevision">,
  ): Promise<MemoryDocument> {
    const current = await this.getTeammateContextMemory(contextId);

    return requestApi("patch", "/memory/documents/{document_id}", {
      path: { document_id: current.name },
      query: {
        teammate_context_id: contextId,
      },
      body: input,
    });
  }

  async getTeammateComputer(contextId: string): Promise<TeammateComputer> {
    return (await readEnvironmentOfKind("teammate_computer", contextId)).detail;
  }

  async performTeammateComputerAction(contextId: string, action: TeammateComputerAction) {
    return teammateComputerActionResponseSchema.parse(
      await actOnEnvironment(contextId, action, "teammate_computer"),
    );
  }

  async takeOverTeammateComputer(contextId: string, recordTeaching = false) {
    return teammateComputerTakeoverResponseSchema.parse(
      await actOnEnvironment(
        contextId,
        { action: "takeover", record_teaching: recordTeaching },
        "teammate_computer",
      ),
    );
  }

  async viewTeammateComputer(contextId: string) {
    return teammateComputerTakeoverResponseSchema.parse(
      await actOnEnvironment(contextId, { action: "view" }, "teammate_computer"),
    );
  }

  async releaseTeammateComputer(contextId: string, fence: number): Promise<TeammateComputer> {
    return teammateComputerSchema.parse(
      await actOnEnvironment(contextId, { action: "release", fence }, "teammate_computer"),
    );
  }

  publishTeammateToWorkspace(teammateId: string, workspaceId: string): Promise<TeammateResponse> {
    return requestApi("post", "/teammates/{teammate_id}/publish", {
      path: { teammate_id: teammateId },
      body: {
        workspace_id: workspaceId,
      },
    });
  }

  async recordTeammateFeedback(
    teammateId: string,
    input: RecordTeammateFeedbackInput,
  ): Promise<void> {
    await requestApi("post", "/teammates/{teammate_id}/feedback", {
      path: { teammate_id: teammateId },
      body: input,
    });
  }

  listTeammates(): Promise<TeammateResponse[]> {
    return listApiItems("/teammates");
  }

  listTeammateGroups(): Promise<TeammateGroup[]> {
    return listApiItems("/teammates/groups");
  }

  listTeammateRoster(): Promise<TeammateRosterEntry[]> {
    return listApiItems("/teammates/roster");
  }

  createTeammateGroup(input: CreateTeammateGroupInput): Promise<TeammateGroup> {
    return requestApi("post", "/teammates/groups", { body: input });
  }

  async listSharedTeammates(filters: SharedTeammateFilters = {}): Promise<SharedTeammateSummary[]> {
    return (await listMarketplace(filters)).data;
  }

  async listFeaturedSharedTeammates(limit = 10): Promise<SharedTeammateSummary[]> {
    return (await listMarketplace({ featured: true, limit })).data;
  }

  installSharedTeammate(sharedTeammateId: string): Promise<unknown> {
    return requestApi("post", "/teammates/marketplace/{listing_id}/installation", {
      path: { listing_id: sharedTeammateId },
    });
  }

  async getSharedTeammateListingForTeammate(
    teammateId: string,
  ): Promise<SharedTeammateSummary | null> {
    return (await listMarketplace({ teammate_id: teammateId })).data[0] ?? null;
  }

  shareTeammate(
    teammateId: string,
    name: string,
    description?: string | null,
    avatarUrl?: string | null,
    category?: string | null,
    tags?: string[] | null,
  ): Promise<unknown> {
    return requestApi("post", "/teammates/marketplace", {
      body: {
        agent_id: teammateId,
        name,
        description: description ?? undefined,
        avatar_url: avatarUrl ?? undefined,
        category: category ?? undefined,
        tags: tags ?? undefined,
      },
    });
  }

  async unshareTeammate(sharedTeammateId: string): Promise<void> {
    await requestApi("delete", "/teammates/marketplace/{listing_id}", {
      path: { listing_id: sharedTeammateId },
    });
  }

  async getSharedCategories(): Promise<string[]> {
    return (await listMarketplace({ limit: 1 })).categories ?? [];
  }

  async getSharedTags(): Promise<string[]> {
    return (await listMarketplace({ limit: 1 })).tags ?? [];
  }

  createTeammate(data: CreateTeammateInput): Promise<TeammateResponse> {
    return requestApi("post", "/teammates", {
      body: {
        ...toTeammatePayload(data),
        name: data.name,
        workspace_id: data.workspace_id || undefined,
      },
    });
  }

  hireTeammate(data: HireTeammateInput): Promise<TeammateResponse> {
    return requestApi("post", "/teammates/hire", { body: data });
  }

  updateTeammate(teammateId: string, data: UpdateTeammateInput): Promise<TeammateResponse> {
    return requestApi("patch", "/teammates/{teammate_id}", {
      path: { teammate_id: teammateId },
      body: { ...toTeammatePayload(data), name: data.name },
    });
  }

  async deleteTeammate(teammateId: string): Promise<void> {
    await requestApi("delete", "/teammates/{teammate_id}", {
      path: { teammate_id: teammateId },
    });
  }
}
