import type { ConversationThread, ListPage } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function getConversationBranches(
  conversationId: string,
): Promise<ListPage<ConversationThread>> {
  return requestApi("get", "/conversations/{conversation_id}/branches", {
    path: { conversation_id: conversationId },
  });
}
