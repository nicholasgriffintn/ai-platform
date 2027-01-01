import type { ConversationHandle, DelegationListResponse } from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

export function listConversationDelegations(
  conversationId: string,
): Promise<DelegationListResponse> {
  return requestApi("get", "/conversations/{conversation_id}/delegations", {
    path: { conversation_id: conversationId },
  });
}

export async function cancelConversationDelegations(conversationId: string): Promise<void> {
  await requestApi("post", "/conversations/{conversation_id}/delegations/cancel", {
    path: { conversation_id: conversationId },
  });
}

export function listConversationHandles(): Promise<ConversationHandle[]> {
  return listApiItems("/conversations/handles");
}

export function revokeConversationHandle(handleId: string): Promise<void> {
  return requestApi("delete", "/conversations/handles/{handle_id}", {
    path: { handle_id: handleId },
  }).then(() => undefined);
}
