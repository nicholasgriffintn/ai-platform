import {
  approvalSchema,
  type Place,
  type RecipeConnectorAccount,
  type RecipeConnectorAccountUpdateRequest,
  type RecipeConnectorApiKeyRequest,
  type RecipeConnectorListQuery,
  type RecipeConnectorManifest,
  type RecipeConnectorProvider,
  type RecipeConnectorsResponse,
  type RecipeConnectorStartResponse,
} from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

export async function listRecipeConnectors(
  query: RecipeConnectorListQuery = {},
): Promise<RecipeConnectorsResponse> {
  return { connectors: await listApiItems("/connectors", { query }) };
}

export function getRecipeConnector(
  provider: RecipeConnectorProvider,
): Promise<RecipeConnectorManifest> {
  return requestApi("get", "/connectors/{connector_id}", { path: { connector_id: provider } });
}

export function startRecipeConnector(
  provider: RecipeConnectorProvider,
  returnTo?: string,
  authConfigId?: string,
): Promise<RecipeConnectorStartResponse> {
  return requestApi("post", "/connectors/{connector_id}/connect", {
    path: { connector_id: provider },
    body: {
      returnTo,
      authConfigId,
    },
  });
}

export function storeRecipeConnectorApiKey(
  provider: RecipeConnectorProvider,
  request: RecipeConnectorApiKeyRequest,
): Promise<{ success: boolean }> {
  return requestApi("post", "/connectors/{connector_id}/api_key", {
    path: { connector_id: provider },
    body: request,
  });
}

export function disconnectRecipeConnector(
  provider: RecipeConnectorProvider,
): Promise<{ success: boolean }> {
  return requestApi("delete", "/connectors/{connector_id}", { path: { connector_id: provider } });
}

export async function listRecipeConnectorAccounts(
  provider: RecipeConnectorProvider,
): Promise<{ accounts: RecipeConnectorAccount[] }> {
  return {
    accounts: await listApiItems("/connectors/{connector_id}/accounts", {
      path: { connector_id: provider },
    }),
  };
}

export function updateRecipeConnectorAccount(
  provider: RecipeConnectorProvider,
  request: RecipeConnectorAccountUpdateRequest,
): Promise<RecipeConnectorAccount> {
  const { accountId, ...update } = request;

  return requestApi("patch", "/connectors/{connector_id}/accounts/{account_id}", {
    path: { connector_id: provider, account_id: accountId },
    body: update,
  });
}

export async function resolveConnectorOperationApproval(
  approvalId: string,
  resolution: "approved" | "rejected",
): Promise<{ approval: { id: string; state: "approved" | "rejected" } }> {
  const approval = approvalSchema.parse(
    await requestApi("patch", "/approvals/{approval_id}", {
      path: { approval_id: approvalId },
      body: {
        state: resolution,
      },
    }),
  );

  return { approval: { id: approval.id, state: resolution } };
}

export function searchConnectorPlaces(
  provider: RecipeConnectorProvider,
  query: string,
): Promise<{ places: Place[] }> {
  return requestApi("get", "/connectors/{connector_id}/places", {
    path: { connector_id: provider },
    query: { query },
  });
}
