import type { Ai, D1Database, R2Bucket } from "@cloudflare/workers-types";
import type { TelemetryStream } from "@ngriffin_uk/polychat-ai-telemetry";

export interface ProviderEnv {
  AI?: Ai;
  TELEMETRY_STREAM?: TelemetryStream;
  DB?: D1Database;
  PRIVATE_ASSETS_BUCKET?: R2Bucket;
  ACCOUNT_ID?: string;
  API_BASE_URL?: string;
  AI_GATEWAY_TOKEN?: string;
  CLOUDFLARE_WEB_SEARCH_TOKEN?: string;
  CLOUDFLARE_WEB_SEARCH_PROVIDER?: string;
  CLOUDFLARE_WEB_SEARCH_BYOK_ALIAS?: string;
  CLOUDFLARE_AI_SEARCH_TOKEN?: string;
  CLOUDFLARE_AI_SEARCH_NAMESPACE?: string;
  CLOUDFLARE_AI_SEARCH_INSTANCE?: string;
  AWS_REGION?: string;
  AZURE_API_VERSION?: string;
  AZURE_RESOURCE_NAME?: string;
  BEDROCK_AWS_ACCESS_KEY?: string;
  BEDROCK_AWS_SECRET_KEY?: string;
  BEDROCK_AWS_REGION?: string;
  BEDROCK_MANTLE_AWS_REGION?: string;
  DASHSCOPE_BASE_URL?: string;
  EMBEDDINGS_OUTPUT_BUCKET?: string;
  EMBEDDINGS_OUTPUT_BUCKET_OWNER?: string;
  EXA_API_KEY?: string;
  GREENPT_API_KEY?: string;
  PARALLEL_API_KEY?: string;
  PERPLEXITY_API_KEY?: string;
  SAGEMAKER_AWS_ACCESS_KEY?: string;
  SAGEMAKER_AWS_SECRET_KEY?: string;
  SERPER_API_KEY?: string;
  SHIELDSTRAL_API_KEY?: string;
  SHIELDSTRAL_BASE_URL?: string;
  SHIELDSTRAL_MODEL?: string;
  SHIELDSTRAL_POLICY?: string;
  SHIELDSTRAL_POLICY_VERSION?: string;
  SHIELDSTRAL_THRESHOLD?: string;
  TAVILY_API_KEY?: string;
  TYPESAFE_API_KEY?: string;
  TYPESAFE_BASE_URL?: string;
  AICORE_DEPLOYMENT_ID?: string;
  AICORE_RESOURCE_GROUP?: string;
  AICORE_SERVICE_KEY?: string;
  BOUNDLESS_API_KEY?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_KEY?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_GATEWAY_ID?: string;
  CRUSOE_API_KEY?: string;
  DATABRICKS_HOST?: string;
  DATABRICKS_TOKEN?: string;
  DIGITALOCEAN_ACCESS_TOKEN?: string;
  EDENAI_API_KEY?: string;
  GITLAB_AI_GATEWAY_URL?: string;
  GITLAB_INSTANCE_URL?: string;
  GITLAB_TOKEN?: string;
  HELICONE_API_KEY?: string;
  IOINTELLIGENCE_API_KEY?: string;
  MODAL_PROXY_TOKEN?: string;
  NEARAI_API_KEY?: string;
  NOVITA_API_KEY?: string;
  OCI_GENAI_API_KEY?: string;
  OCI_GENAI_BASE_URL?: string;
  PHALA_AI_API_KEY?: string;
  POE_API_KEY?: string;
  SAMBANOVA_API_KEY?: string;
  SCALEWAY_API_KEY?: string;
  SILICONFLOW_API_KEY?: string;
  SNOWFLAKE_ACCOUNT?: string;
  SNOWFLAKE_CORTEX_PAT?: string;
  TINFOIL_API_KEY?: string;
  VENICE_API_KEY?: string;
  VULTR_API_KEY?: string;
  WATSONX_AI_APIKEY?: string;
  WATSONX_AI_PROJECT_ID?: string;
  WATSONX_REGION?: string;
  [key: string]: unknown;
}

export interface ProviderUser {
  id: number;
  email?: string | null;
  plan_id?: string | null;
}

export interface ProviderRequestContext {
  env?: ProviderEnv;
  user?: ProviderUser;
  anonymousUser?: { id: string } | null;
  experimentAssignments?: Readonly<Record<string, string>>;
}
