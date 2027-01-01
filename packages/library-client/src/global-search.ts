import type { GlobalSearchResponse } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function searchPolychat(query: string, limit = 8): Promise<GlobalSearchResponse> {
  return requestApi("get", "/search", { query: { query, limit } });
}
