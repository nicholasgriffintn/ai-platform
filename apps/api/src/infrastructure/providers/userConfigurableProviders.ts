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
import { PROVIDER_DOC_LINKS } from "~/infrastructure/providers/providerDocLinks";

export interface ProviderConfigurationField {
  key: string;
  label: string;
  type: "text" | "password";
  required?: boolean;
  placeholder?: string;
  description?: string;
  helpText?: string;
  helpUrl?: string;
  helpLinkLabel?: string;
}

export interface UserConfigurableProvider {
  id: string;
  name: string;
  type: "chat" | "messaging" | "decision" | "embedding";
  description?: string;
  configurationFields?: ProviderConfigurationField[];
  helpUrl?: string;
  helpLinkLabel?: string;
}

function isChatProviderId(providerId: string): boolean {
  return listChatProviders().includes(providerId);
}

const CLOUDFLARE_ACCOUNT_ID_HELP = {
  helpText: "Find it in the Cloudflare dashboard under Workers & Pages → Overview (right sidebar).",
  helpUrl: "https://developers.cloudflare.com/fundamentals/account/find-account-id/",
  helpLinkLabel: "How to find your Account ID",
};

const CHAT_PROVIDER_CONFIGURATION_FIELDS: Record<string, ProviderConfigurationField[]> = {
  databricks: [
    {
      key: "DATABRICKS_HOST",
      label: "Workspace URL",
      type: "text",
      required: true,
      placeholder: "https://your-workspace.cloud.databricks.com",
      helpText:
        "The URL you use to sign in to your Databricks workspace — copy it from your browser's address bar.",
    },
    {
      key: "DATABRICKS_TOKEN",
      label: "Access token",
      type: "password",
      required: true,
      helpText:
        "In your workspace, click your username → Settings → Developer → Access tokens → Manage to create one.",
      helpUrl: "https://docs.databricks.com/aws/en/dev-tools/auth/pat",
      helpLinkLabel: "Databricks token guide",
    },
  ],
  "snowflake-cortex": [
    {
      key: "SNOWFLAKE_ACCOUNT",
      label: "Account identifier",
      type: "text",
      required: true,
      placeholder: "myorg-myaccount",
      helpText:
        "Your organisation and account name joined with a dash — shown in your Snowflake URL and the Account Details dialog.",
      helpUrl: "https://docs.snowflake.com/en/user-guide/admin-account-identifier",
      helpLinkLabel: "Account identifier docs",
    },
    {
      key: "SNOWFLAKE_CORTEX_PAT",
      label: "Programmatic access token",
      type: "password",
      required: true,
      helpText:
        "Create one in Snowsight under your user menu → Profile → Security → Programmatic access tokens, and grant it the CORTEX_USER role.",
      helpUrl: "https://docs.snowflake.com/en/user-guide/programmatic-access-tokens",
      helpLinkLabel: "Programmatic access token docs",
    },
  ],
  watsonx: [
    {
      key: "WATSONX_AI_APIKEY",
      label: "IBM Cloud API key",
      type: "password",
      required: true,
      helpText: "Create one in IBM Cloud under Manage → Access (IAM) → API keys.",
      helpUrl: "https://cloud.ibm.com/docs/account?topic=account-userapikey",
      helpLinkLabel: "IBM Cloud API key docs",
    },
    {
      key: "WATSONX_AI_PROJECT_ID",
      label: "Project ID",
      type: "text",
      required: true,
      helpText:
        "Open your project in watsonx.ai and copy the ID from the URL or the project's Manage tab.",
      helpUrl: "https://cloud.ibm.com/apidocs/watsonx-ai",
      helpLinkLabel: "watsonx.ai API docs",
    },
    {
      key: "WATSONX_REGION",
      label: "Region",
      type: "text",
      placeholder: "us-south",
      helpText: "The region of your watsonx.ai instance, e.g. us-south, eu-de or au-syd.",
    },
  ],
  "sap-ai-core": [
    {
      key: "AICORE_SERVICE_KEY",
      label: "Service key (JSON)",
      type: "password",
      required: true,
      description: "The service key JSON from your SAP AI Core instance.",
      helpText:
        "In the SAP BTP cockpit, open your AI Core instance → Service Keys and create or copy a key.",
      helpUrl: "https://help.sap.com/docs/sap-ai-core",
      helpLinkLabel: "SAP AI Core docs",
    },
    {
      key: "AICORE_DEPLOYMENT_ID",
      label: "Deployment ID",
      type: "text",
      required: true,
      helpText:
        "Created when you deploy a model in SAP AI Launchpad — copy the ID from the deployment details.",
    },
    {
      key: "AICORE_RESOURCE_GROUP",
      label: "Resource group",
      type: "text",
      placeholder: "default",
      helpText: "Defaults to default — use the resource group your deployment belongs to.",
    },
  ],
  "cloudflare-ai-gateway": [
    {
      key: "CLOUDFLARE_ACCOUNT_ID",
      label: "Account ID",
      type: "text",
      required: true,
      ...CLOUDFLARE_ACCOUNT_ID_HELP,
    },
    {
      key: "CLOUDFLARE_GATEWAY_ID",
      label: "Gateway ID",
      type: "text",
      required: true,
      helpText:
        "Create a gateway in the AI Gateway dashboard, then copy its ID from the gateway details.",
      helpUrl: "https://developers.cloudflare.com/ai-gateway/get-started/",
      helpLinkLabel: "AI Gateway setup guide",
    },
    {
      key: "CLOUDFLARE_API_TOKEN",
      label: "Gateway token",
      type: "password",
      required: true,
      description: "A token created in the AI Gateway dashboard.",
      helpText: "Created in the AI Gateway dashboard under the gateway's authentication settings.",
      helpUrl: "https://developers.cloudflare.com/ai-gateway/",
      helpLinkLabel: "AI Gateway docs",
    },
  ],
  "workers-ai": [
    {
      key: "CLOUDFLARE_ACCOUNT_ID",
      label: "Account ID",
      type: "text",
      required: true,
      ...CLOUDFLARE_ACCOUNT_ID_HELP,
    },
    {
      key: "CLOUDFLARE_API_KEY",
      label: "API token",
      type: "password",
      required: true,
      description: "A Cloudflare API token with Workers AI permissions for your account.",
      helpText:
        "Create one under My Profile → API Tokens with Workers AI permissions for your account.",
      helpUrl: "https://dash.cloudflare.com/profile/api-tokens",
      helpLinkLabel: "Create an API token",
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
    helpUrl: PROVIDER_DOC_LINKS[providerId],
    helpLinkLabel: PROVIDER_DOC_LINKS[providerId] ? "Documentation" : undefined,
  };
}
