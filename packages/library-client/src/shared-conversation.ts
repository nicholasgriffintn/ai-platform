import type { Message } from "@ngriffin_uk/polychat-library-chat/conversation-types";

import { normaliseConversationItems } from "./conversation-response.js";
import { requestApi } from "./openapi-client.js";

const SHARED_CONVERSATION_PAGE_LIMIT = 100;
const MAX_SHARED_CONVERSATION_PAGES = 10_000;

export interface SharedConversationHistory {
  messages: Message[];
  share_id: string;
  shared_through?: number | null;
}

export interface ConversationShare {
  share_id: string;
  shared_through: number;
}

export async function fetchSharedConversationHistory(
  shareId: string,
): Promise<SharedConversationHistory> {
  const messages: Message[] = [];
  const seenMessageIds = new Set<string>();
  const seenCursors = new Set<string>();
  let after: string | undefined;
  let resolvedShareId = shareId;

  for (let page = 0; page < MAX_SHARED_CONVERSATION_PAGES; page++) {
    const shared = await requestApi("get", "/conversations/shared/{token}", {
      path: { token: shareId },
      query: { limit: SHARED_CONVERSATION_PAGE_LIMIT, after },
    });
    const pageData: SharedConversationHistory = {
      messages: normaliseConversationItems(shared.items),
      share_id: shared.share_id,
      shared_through: shared.shared_through,
    };

    resolvedShareId = pageData.share_id;
    for (const message of pageData.messages) {
      if (message.id) {
        if (seenMessageIds.has(message.id)) {
          continue;
        }

        seenMessageIds.add(message.id);
      }

      messages.push(message);
    }

    if (pageData.messages.length < SHARED_CONVERSATION_PAGE_LIMIT) {
      break;
    }

    const nextCursor = pageData.messages.at(-1)?.id;

    if (!nextCursor || seenCursors.has(nextCursor)) {
      break;
    }

    seenCursors.add(nextCursor);
    after = nextCursor;
  }

  return {
    messages,
    share_id: resolvedShareId,
  };
}
