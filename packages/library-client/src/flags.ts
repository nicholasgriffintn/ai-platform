import type { FlagBootstrapResponse } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function getFlagBootstrap(): Promise<FlagBootstrapResponse> {
  return requestApi("get", "/flags/bootstrap");
}
