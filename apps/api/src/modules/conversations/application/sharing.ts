import { authorise } from "@ngriffin_uk/polychat-library-policy";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { Repositories } from "~/infrastructure/database/repositories";
import { formatStoredMessage } from "~/modules/conversations/application/stored-message";
import { messagesSharedThrough } from "~/modules/conversations/domain/share-cutoff";
import { loadVisibleConversationMessagePage } from "~/modules/conversations/domain/visibleMessagePagination";
import { ConversationRepository } from "~/modules/conversations/infrastructure/ConversationRepository";
import { MessageRepository } from "~/modules/conversations/infrastructure/MessageRepository";
import { hasSnapshotPart } from "~/modules/responses/application/engine/messages/parts";
import type { Message, User } from "~/types";

export interface ConversationSharingScope {
  repositories: Repositories;
  user?: User | null;
  canAccessConversation(conversation: Record<string, unknown>): Promise<boolean>;
  assertWriteOwnership(): Promise<void>;
}

async function loadOwnedConversation(
  scope: ConversationSharingScope,
  conversationId: string,
  action: "share" | "unshare",
): Promise<Record<string, unknown>> {
  if (!scope.user?.id) {
    throw new AssistantError(
      `User ID is required to ${action} conversations`,
      ErrorType.AUTHENTICATION_ERROR,
    );
  }

  const conversation = await scope.repositories
    .get(ConversationRepository)
    .getConversation(conversationId);

  if (!conversation) {
    throw new AssistantError("Conversation not found", ErrorType.NOT_FOUND);
  }

  if (!(await scope.canAccessConversation(conversation))) {
    throw new AssistantError(
      `You don't have permission to ${action} this conversation`,
      ErrorType.FORBIDDEN,
    );
  }

  return conversation;
}

export interface ConversationShare {
  share_id: string;
  shared_through: number;
}

export interface PublicConversationPage {
  messages: Message[];
  sharedThrough: number | null;
}

export async function shareConversation(
  scope: ConversationSharingScope,
  conversationId: string,
  now = Date.now(),
): Promise<ConversationShare> {
  const conversation = await loadOwnedConversation(scope, conversationId, "share");

  if (
    !authorise("conversation.share", {
      actorId: String(scope.user?.id),
      ownerId:
        typeof conversation.user_id === "number" || typeof conversation.user_id === "string"
          ? String(conversation.user_id)
          : "",
      project: Boolean(conversation.project_id),
    }).allowed
  ) {
    throw new AssistantError(
      "Project conversations cannot be shared publicly",
      ErrorType.FORBIDDEN,
      403,
    );
  }

  const share_id =
    typeof conversation.share_id === "string" && conversation.share_id
      ? conversation.share_id
      : generateId();

  await scope.assertWriteOwnership();
  const updated = await scope.repositories
    .get(ConversationRepository)
    .updateConversation(conversationId, {
      is_public: true,
      share_id,
      shared_through: now,
    });

  if (!updated) {
    throw new AssistantError("Failed to share conversation", ErrorType.UNKNOWN_ERROR);
  }

  return { share_id, shared_through: now };
}

export async function unshareConversation(
  scope: ConversationSharingScope,
  conversationId: string,
): Promise<void> {
  await loadOwnedConversation(scope, conversationId, "unshare");
  await scope.assertWriteOwnership();
  const updated = await scope.repositories
    .get(ConversationRepository)
    .updateConversation(conversationId, {
      is_public: false,
      share_id: null,
      shared_through: null,
    });

  if (!updated) {
    throw new AssistantError("Failed to unshare conversation", ErrorType.UNKNOWN_ERROR);
  }
}

export async function getPublicConversation(
  repositories: Repositories,
  shareId: string,
  limit = 50,
  after?: string,
  options?: { includeArchived?: boolean },
): Promise<PublicConversationPage> {
  const conversation = await repositories
    .get(ConversationRepository)
    .getConversationByShareId(shareId);

  if (!conversation || conversation.project_id) {
    throw new AssistantError("Shared conversation not found", ErrorType.NOT_FOUND);
  }

  if (
    !authorise("conversation.public", {
      project: Boolean(conversation.project_id),
      isPublic: Boolean(conversation.is_public),
    }).allowed
  ) {
    throw new AssistantError("This conversation is not publicly shared", ErrorType.FORBIDDEN);
  }

  if (typeof conversation.id !== "string") {
    throw new AssistantError("Shared conversation not found", ErrorType.NOT_FOUND);
  }

  const sharedThrough =
    typeof conversation.shared_through === "number" ? conversation.shared_through : null;
  const messages = await loadVisibleConversationMessagePage({
    conversationId: conversation.id,
    limit,
    after,
    includeArchived: options?.includeArchived ?? false,
    loadMessages: (conversationId, pageLimit, cursor, pageOptions) =>
      repositories
        .get(MessageRepository)
        .getMessages(conversationId, pageLimit, cursor, pageOptions),
    formatMessage: formatStoredMessage,
    isHiddenMessage: hasSnapshotPart,
  });

  return { messages: messagesSharedThrough(messages, sharedThrough), sharedThrough };
}
