import type {
  ConversationOrganisation,
  UpdateConversationOrganisation,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function getConversationOrganisation(
  conversationId: string,
): Promise<ConversationOrganisation> {
  return requestApi("get", "/conversations/{conversation_id}/organisation", {
    path: { conversation_id: conversationId },
  });
}

export function updateConversationOrganisation(
  conversationId: string,
  input: UpdateConversationOrganisation,
): Promise<ConversationOrganisation> {
  return requestApi("patch", "/conversations/{conversation_id}/organisation", {
    path: { conversation_id: conversationId },
    body: input,
  });
}

export function moveConversationToGroup(
  conversationId: string,
  groupId: string | null,
): Promise<ConversationOrganisation> {
  return requestApi("patch", "/conversations/{conversation_id}/organisation", {
    path: { conversation_id: conversationId },
    body: { groupId },
  });
}
