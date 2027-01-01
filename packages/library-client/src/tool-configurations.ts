import type {
  ModelToolId,
  SavedToolConfiguration,
  SaveToolConfiguration,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function fetchToolConfigurations(): Promise<SavedToolConfiguration[]> {
  return (await requestApi("get", "/tools/configurations")).data;
}

export async function saveToolConfiguration(
  toolId: ModelToolId,
  input: SaveToolConfiguration,
): Promise<SavedToolConfiguration> {
  return requestApi("patch", "/tools/{tool_id}/configuration", {
    path: { tool_id: toolId },
    body: input,
  });
}
