import { formatProviderLabel } from "@ngriffin_uk/polychat-schemas";

import {
  listChatProviders,
  listConfigurableChatProviders,
} from "~/infrastructure/providers/capabilities/chat";
import {
  getDecisionProviderVendor,
  listConfigurableDecisionProviders,
} from "~/infrastructure/providers/capabilities/decision";
import {
  getMessagingProviderMetadata,
  isMessagingProviderId,
  listConfigurableMessagingProviders,
} from "~/infrastructure/providers/capabilities/messaging";

export interface ProviderConfigurationField {
  key: string;
  label: string;
  type: "text" | "password";
  required?: boolean;
  placeholder?: string;
  description?: string;
}

export interface UserConfigurableProvider {
  id: string;
  name: string;
  type: "chat" | "messaging" | "decision" | "embedding";
  description?: string;
  configurationFields?: ProviderConfigurationField[];
}

function isChatProviderId(providerId: string): boolean {
  return listChatProviders().includes(providerId);
}

const CHAT_PROVIDER_CONFIGURATION_FIELDS: Record<string, ProviderConfigurationField[]> = {
  databricks: [
    {
      key: "DATABRICKS_HOST",
      label: "Workspace URL",
      type: "text",
      required: true,
      placeholder: "https://your-workspace.cloud.databricks.com",
    },
    { key: "DATABRICKS_TOKEN", label: "Access token", type: "password", required: true },
  ],
  "snowflake-cortex": [
    {
      key: "SNOWFLAKE_ACCOUNT",
      label: "Account identifier",
      type: "text",
      required: true,
      placeholder: "myorg-myaccount",
    },
    {
      key: "SNOWFLAKE_CORTEX_PAT",
      label: "Programmatic access token",
      type: "password",
      required: true,
    },
  ],
  watsonx: [
    { key: "WATSONX_AI_APIKEY", label: "IBM Cloud API key", type: "password", required: true },
    { key: "WATSONX_AI_PROJECT_ID", label: "Project ID", type: "text", required: true },
    { key: "WATSONX_REGION", label: "Region", type: "text", placeholder: "us-south" },
  ],
  "sap-ai-core": [
    {
      key: "AICORE_SERVICE_KEY",
      label: "Service key (JSON)",
      type: "password",
      required: true,
      description: "The service key JSON from your SAP AI Core instance.",
    },
    { key: "AICORE_DEPLOYMENT_ID", label: "Deployment ID", type: "text", required: true },
    {
      key: "AICORE_RESOURCE_GROUP",
      label: "Resource group",
      type: "text",
      placeholder: "default",
    },
  ],
  "cloudflare-ai-gateway": [
    { key: "CLOUDFLARE_ACCOUNT_ID", label: "Account ID", type: "text", required: true },
    { key: "CLOUDFLARE_GATEWAY_ID", label: "Gateway ID", type: "text", required: true },
    {
      key: "CLOUDFLARE_API_TOKEN",
      label: "Gateway token",
      type: "password",
      required: true,
      description: "A token created in the AI Gateway dashboard.",
    },
  ],
  "workers-ai": [
    { key: "CLOUDFLARE_ACCOUNT_ID", label: "Account ID", type: "text", required: true },
    {
      key: "CLOUDFLARE_API_KEY",
      label: "API token",
      type: "password",
      required: true,
      description: "A Cloudflare API token with Workers AI permissions for your account.",
    },
  ],
};

export function listConfigurableUserProviderIds(): string[] {
  return Array.from(
    new Set([
      "dynamodb-vectors",
      ...listConfigurableChatProviders(),
      ...listConfigurableDecisionProviders().filter((providerId) => !isChatProviderId(providerId)),
      ...listConfigurableMessagingProviders(),
    ]),
  ).sort();
}

export function getUserConfigurableProviderMetadata(providerId: string): UserConfigurableProvider {
  if (providerId === "dynamodb-vectors") {
    return {
      id: providerId,
      name: "DynamoDB Vectors",
      type: "embedding",
      description: "Store document and memory vectors in Amazon DynamoDB.",
    };
  }

  if (isMessagingProviderId(providerId)) {
    const metadata = getMessagingProviderMetadata(providerId);

    if (metadata) {
      return {
        id: metadata.id,
        name: metadata.name,
        type: "messaging",
        description: metadata.description,
        configurationFields: metadata.configurationFields,
      };
    }
  }

  const decisionVendor = isChatProviderId(providerId)
    ? undefined
    : getDecisionProviderVendor(providerId);

  if (decisionVendor) {
    return {
      id: providerId,
      name: decisionVendor,
      type: "decision",
      description:
        "Jev, a System One decision model. Calibrated yes/no, choice and score answers for guardrails, memory gating and the decide tool.",
    };
  }

  return {
    id: providerId,
    name: formatProviderLabel(providerId),
    type: "chat",
    configurationFields: CHAT_PROVIDER_CONFIGURATION_FIELDS[providerId],
  };
}
