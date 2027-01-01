import type {
  CapabilityCatalogResponse,
  PublicCapabilityCatalogueResponse,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function fetchCapabilityCatalog(projectId?: string): Promise<CapabilityCatalogResponse> {
  return requestApi("get", "/capabilities", { query: { project_id: projectId } });
}

export function fetchPublicCapabilityCatalogue(): Promise<PublicCapabilityCatalogueResponse> {
  return requestApi("get", "/capabilities/catalogue");
}
