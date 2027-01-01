import type {
  SuggestSystemModelChoicesInput,
  SystemModelChoicesResponse,
  SystemModelSuggestionsResponse,
  UpdateSystemModelChoicesInput,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function getModelChoices(workspaceId?: string): Promise<SystemModelChoicesResponse> {
  return requestApi("get", "/models/choices", { query: { workspace_id: workspaceId } });
}

export function updateModelChoices(
  input: UpdateSystemModelChoicesInput,
): Promise<SystemModelChoicesResponse> {
  return requestApi("patch", "/models/choices", { body: input });
}

export function suggestModelChoices(
  input: SuggestSystemModelChoicesInput,
): Promise<SystemModelSuggestionsResponse> {
  return requestApi("post", "/models/choices/suggestions", { body: input });
}
