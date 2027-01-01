import {
  ACCOUNT_EXPORT_NEXT_HEADER,
  decodeModelList,
  type ModelConfig,
  type ModelTiersResponse,
  type ApiKeySummary,
  type ProviderSetting,
  type ProviderSyncStatus,
  type Tool,
} from "@ngriffin_uk/polychat-schemas";

import { fetchApiOrThrow } from "../fetch-wrapper.js";
import { listApiItems, requestApi } from "../openapi-client.js";
import { withQuery } from "../request.js";

const PROVIDER_TIMEOUT_MS = 10000;

export interface AccountExportPart {
  blob: Blob;
  nextAfter: string | null;
}

export class UserService {
  async exportAccountData(after?: string): Promise<AccountExportPart> {
    const response = await fetchApiOrThrow(
      after ? withQuery("/account/export/files", { after }) : "/account/export",
    );

    return {
      blob: await response.blob(),
      nextAfter: response.headers.get(ACCOUNT_EXPORT_NEXT_HEADER),
    };
  }

  async fetchModels(): Promise<ModelConfig> {
    return decodeModelList(
      await requestApi("get", "/models", { cache: "no-store", timeoutMs: PROVIDER_TIMEOUT_MS }),
    );
  }

  async fetchModelTiers(): Promise<ModelTiersResponse> {
    return requestApi("get", "/models/tiers", { timeoutMs: PROVIDER_TIMEOUT_MS });
  }

  async fetchModelCatalogue(): Promise<ModelConfig> {
    return decodeModelList(
      await requestApi("get", "/models/catalogue", { timeoutMs: PROVIDER_TIMEOUT_MS }),
    );
  }

  async fetchTools(projectId?: string, workspaceId?: string): Promise<Tool[]> {
    const page = await requestApi("get", "/tools", {
      query: { project_id: projectId, workspace_id: workspaceId },
      timeoutMs: PROVIDER_TIMEOUT_MS,
    });

    return page.data;
  }

  async storeProviderApiKey(
    providerId: string,
    apiKey: string,
    secretKey?: string,
    configuration?: Record<string, unknown>,
  ): Promise<void> {
    await requestApi("patch", "/providers/{provider_id}", {
      path: { provider_id: providerId },
      body: { apiKey, secretKey, configuration },
      timeoutMs: PROVIDER_TIMEOUT_MS,
    });
  }

  async getProviders(): Promise<{
    settings: ProviderSetting[];
    syncStatus: ProviderSyncStatus;
  }> {
    const page = await requestApi("get", "/providers");

    return { settings: page.data, syncStatus: page.sync_status };
  }

  deleteProviderApiKey(providerId: string): Promise<void> {
    return requestApi("delete", "/providers/{provider_id}", {
      path: { provider_id: providerId },
    }).then(() => undefined);
  }

  async syncProviders(): Promise<void> {
    await requestApi("post", "/providers/sync");
  }

  getUserApiKeys(): Promise<ApiKeySummary[]> {
    return listApiItems("/api_keys");
  }

  createApiKey(name?: string): Promise<ApiKeySummary & { apiKey: string }> {
    return requestApi("post", "/api_keys", { body: { name } });
  }

  deleteApiKey(keyId: string): Promise<void> {
    return requestApi("delete", "/api_keys/{api_key_id}", { path: { api_key_id: keyId } }).then(
      () => undefined,
    );
  }
}
