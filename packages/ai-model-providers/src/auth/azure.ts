import { misconfigured } from "../errors.js";
import type { Fetcher } from "../http.js";
import type { ProviderCredentials } from "../types.js";
import { OAuthTokenSource } from "./oauth.js";

const MANAGEMENT_SCOPE = "https://management.azure.com/.default";

export interface AzureSettings {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  subscriptionId: string;
  resourceGroup: string;
  workspace: string;
  region: string;
}

export function readAzureSettings(credentials: ProviderCredentials): AzureSettings {
  const { tenantId, clientId, subscriptionId, resourceGroup, workspace, region } =
    credentials.config;
  const clientSecret = credentials.secrets.clientSecret;

  if (!tenantId || !clientId || !clientSecret || !subscriptionId || !resourceGroup || !workspace) {
    throw misconfigured(
      "The Azure connection needs a tenant, client, secret, subscription, resource group and workspace",
    );
  }

  return {
    tenantId,
    clientId,
    clientSecret,
    subscriptionId,
    resourceGroup,
    workspace,
    region: region || "eastus",
  };
}

export function createAzureTokenSource(
  settings: AzureSettings,
  fetcher: Fetcher,
): OAuthTokenSource {
  return new OAuthTokenSource(
    fetcher,
    (scope) => ({
      url: `https://login.microsoftonline.com/${encodeURIComponent(settings.tenantId)}/oauth2/v2.0/token`,
      context: "Signing in to Azure",
      parameters: {
        grant_type: "client_credentials",
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
        scope,
      },
    }),
    MANAGEMENT_SCOPE,
  );
}
