import type {
  Conversation,
  ConversationActivityWindow,
  ConversationListOptions,
  ConversationListPage,
  Message,
} from "@ngriffin_uk/polychat-library-chat/conversation-types";
import {
  compareConversationsBySort,
  conversationActivityCutoff,
} from "@ngriffin_uk/polychat-library-chat/conversations";
import {
  serialiseMessagesForChatRequest,
  serialiseMessagesForConversationUpdate,
} from "@ngriffin_uk/polychat-library-chat/messages";
import {
  artifactBindingReadResponseSchema,
  itemReactionEnvelopeSchema,
  type ItemReactionRequest,
  type MessageReaction,
  conversationGroupSchema,
  messagesToItems,
  queuedChatMessageSchema,
  queuedChatMessagesResponseSchema,
  type ArtifactBindingReadRequest,
  type ArtifactBindingReadResponse,
  type ConversationSubject,
  type ConversationSummary,
  type EnqueueChatMessageRequest,
  type Goal,
  type PermissionMode,
  type QueuedChatMessage,
  type RecordOffPlatformUsageRequest,
} from "@ngriffin_uk/polychat-schemas";
import { goalSchema } from "@ngriffin_uk/polychat-schemas/goals";
import { sortCopy } from "@ngriffin_uk/polychat-utility-core";

import { parseCompactConversationResponse } from "../compact-conversation-response.js";
import {
  normaliseConversationItems,
  normaliseConversationResponse,
} from "../conversation-response.js";
import { requestApi } from "../openapi-client.js";
import type { ConversationShare } from "../shared-conversation.js";

export interface ConversationUpdateRequest {
  archived?: boolean;
  messages?: Message[];
  parent_conversation_id?: string;
  parent_message_id?: string;
  title?: string;
  permission_mode?: PermissionMode;
}

export interface ConversationCompactionResult {
  compacted: boolean;
  conversation: Conversation;
}

export interface ConversationMessagePage {
  messages: Message[];
  hasMore: boolean;
  oldestMessageId: string | null;
}

export interface GetConversationOptions {
  refreshPending?: boolean;
  messageLimit?: number;
}

export class ConversationsService {
  private listFilterQuery(options: ConversationListOptions) {
    return {
      archived: options.archived,
      updated_after: conversationActivityCutoff(options.activity)?.toISOString(),
      q: options.query?.trim() || undefined,
    };
  }

  async listAboutSubject(subject: ConversationSubject): Promise<ConversationSummary[]> {
    const page = await requestApi("get", "/conversations", {
      query: {
        subject_type: subject.type,
        subject_id: subject.id,
        limit: 20,
      },
    });

    return page.data;
  }

  async list(options: ConversationListOptions = {}): Promise<ConversationListPage> {
    const page = await requestApi("get", "/conversations", {
      query: {
        ...this.listFilterQuery(options),
        limit: options.limit,
        after: options.after,
        sort_by: options.sortBy,
        teammate_threads: options.teammateThreads,
      },
    });
    const results = page.data.map((conversation) => {
      let group: unknown = conversation.group ?? null;

      if (typeof group === "string") {
        try {
          group = JSON.parse(group);
        } catch {
          group = null;
        }
      }

      const parsedGroup = conversationGroupSchema.nullable().safeParse(group);

      return {
        ...normaliseConversationResponse(conversation, conversation.id),
        isPinned: conversation.is_pinned === 1,
        isUnread: conversation.is_unread === 1 || conversation.next_response_arrived === 1,
        group: parsedGroup.success ? parsedGroup.data : null,
      };
    });
    const sortBy = options.sortBy ?? "updated";

    return {
      conversations: sortCopy(
        results,
        (a, b) =>
          Number(b.isPinned) - Number(a.isPinned) || compareConversationsBySort(a, b, sortBy),
      ),
      hasMore: page.has_more,
      lastId: page.last_id,
    };
  }

  async setAllArchived(options: {
    archived: boolean;
    activity?: ConversationActivityWindow;
    query?: string;
    teammateThreads?: "include" | "exclude";
  }): Promise<number> {
    const activityCutoff = conversationActivityCutoff(options.activity);
    const data = await requestApi("post", "/conversations/archive", {
      body: {
        archived: options.archived,
        q: options.query?.trim() || undefined,
        updated_after: activityCutoff?.toISOString(),
        teammate_threads: options.teammateThreads,
      },
    });

    return data.archived ?? 0;
  }

  async get(conversationId: string, options?: GetConversationOptions): Promise<Conversation> {
    if (!conversationId) {
      throw new Error("No conversation ID provided");
    }

    const conversation = await requestApi("get", "/conversations/{conversation_id}", {
      path: { conversation_id: conversationId },
      query: {
        refresh_pending: (options?.refreshPending ?? true) ? "true" : undefined,
        item_limit: options?.messageLimit ?? 100,
      },
    });

    return normaliseConversationResponse(conversation, conversationId);
  }

  async getEarlierMessages(
    conversationId: string,
    beforeMessageId: string,
    limit = 100,
  ): Promise<ConversationMessagePage> {
    const page = await requestApi("get", "/conversations/{conversation_id}/items", {
      path: { conversation_id: conversationId },
      query: { before: beforeMessageId, limit },
    });

    return {
      messages: normaliseConversationItems(page.data),
      hasMore: page.has_more,
      oldestMessageId: page.last_id,
    };
  }

  async compact(conversationId: string): Promise<ConversationCompactionResult> {
    if (!conversationId) {
      throw new Error("No conversation ID provided");
    }

    const parsed = parseCompactConversationResponse(
      await requestApi("post", "/responses/compact", { body: { conversation: conversationId } }),
    );

    if (!parsed) {
      throw new Error("Invalid compact conversation response");
    }

    return {
      compacted: parsed.compacted,
      conversation: normaliseConversationResponse(parsed.conversation, conversationId),
    };
  }

  getGoal(conversationId: string): Promise<Goal | null> {
    return this.readGoal(
      requestApi("get", "/conversations/{conversation_id}/goal", {
        path: { conversation_id: conversationId },
      }),
    );
  }

  setGoal(conversationId: string, objective: string, projectId?: string): Promise<Goal | null> {
    return this.readGoal(
      requestApi("post", "/conversations/{conversation_id}/goal", {
        path: { conversation_id: conversationId },
        body: { objective, project_id: projectId },
      }),
    );
  }

  updateGoal(
    conversationId: string,
    status: "active" | "paused" | "cleared",
  ): Promise<Goal | null> {
    return this.readGoal(
      requestApi("patch", "/conversations/{conversation_id}/goal", {
        path: { conversation_id: conversationId },
        body: { status },
      }),
    );
  }

  private async readGoal(request: Promise<{ goal: unknown }>): Promise<Goal | null> {
    const parsed = goalSchema.nullable().safeParse((await request).goal ?? null);

    if (!parsed.success) {
      console.error("Unexpected goal response shape", parsed.error.issues);

      throw new Error("Could not read the goal for this conversation");
    }

    return parsed.data;
  }

  async generateTitle(conversationId: string, messages: Message[]): Promise<string> {
    if (!conversationId) {
      throw new Error("No conversation ID provided");
    }

    const data = await requestApi("post", "/conversations/{conversation_id}/title", {
      path: { conversation_id: conversationId },
      body: { items: messagesToItems(serialiseMessagesForChatRequest(messages)) },
    });

    return data.title;
  }

  async updateTitle(conversationId: string, title: string): Promise<void> {
    await this.update(conversationId, { title });
  }

  async update(conversationId: string, updates: ConversationUpdateRequest): Promise<Conversation> {
    if (!conversationId) {
      throw new Error("No conversation ID provided");
    }

    const { messages, ...rest } = updates;

    return normaliseConversationResponse(
      await requestApi("patch", "/conversations/{conversation_id}", {
        path: { conversation_id: conversationId },
        body: {
          ...rest,
          ...(messages
            ? { items: messagesToItems(serialiseMessagesForConversationUpdate(messages)) }
            : {}),
        },
      }),
      conversationId,
    );
  }

  async recordOffPlatformRunUsage(input: RecordOffPlatformUsageRequest): Promise<void> {
    await requestApi("post", "/usage/events", { body: input });
  }

  async delete(conversationId: string): Promise<void> {
    if (!conversationId) {
      throw new Error("No conversation ID provided");
    }

    await requestApi("delete", "/conversations/{conversation_id}", {
      path: { conversation_id: conversationId },
    });
  }

  async deleteAll(): Promise<void> {
    await requestApi("delete", "/conversations");
  }

  async share(conversationId: string): Promise<ConversationShare> {
    if (!conversationId) {
      throw new Error("No conversation ID provided");
    }

    return requestApi("post", "/conversations/{conversation_id}/share", {
      path: { conversation_id: conversationId },
    });
  }

  async unshare(conversationId: string): Promise<void> {
    if (!conversationId) {
      throw new Error("No conversation ID provided");
    }

    await requestApi("delete", "/conversations/{conversation_id}/share", {
      path: { conversation_id: conversationId },
    });
  }

  async reactToItem(
    conversationId: string,
    request: ItemReactionRequest,
  ): Promise<MessageReaction[]> {
    return itemReactionEnvelopeSchema.parse(
      await requestApi("post", "/conversations/{conversation_id}/reactions", {
        path: { conversation_id: conversationId },
        body: request,
      }),
    ).response.reactions;
  }

  async readArtifactBinding(
    conversationId: string,
    input: ArtifactBindingReadRequest,
  ): Promise<ArtifactBindingReadResponse> {
    return artifactBindingReadResponseSchema.parse(
      await requestApi("post", "/conversations/{conversation_id}/artifact_bindings/read", {
        path: { conversation_id: conversationId },
        body: input,
      }),
    );
  }

  async listQueuedMessages(conversationId: string): Promise<QueuedChatMessage[]> {
    return queuedChatMessagesResponseSchema.parse(
      await requestApi("get", "/conversations/{conversation_id}/queue", {
        path: { conversation_id: conversationId },
      }),
    ).data;
  }

  async queueMessage(
    conversationId: string,
    input: EnqueueChatMessageRequest,
  ): Promise<QueuedChatMessage> {
    return queuedChatMessageSchema.parse(
      await requestApi("post", "/conversations/{conversation_id}/queue", {
        path: { conversation_id: conversationId },
        body: input,
      }),
    );
  }

  async removeQueuedMessage(conversationId: string, queuedId: string): Promise<void> {
    await requestApi("delete", "/conversations/{conversation_id}/queue/{queued_item_id}", {
      path: { conversation_id: conversationId, queued_item_id: queuedId },
    });
  }
}
