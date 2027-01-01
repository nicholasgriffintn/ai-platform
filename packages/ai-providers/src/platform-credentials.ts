import { COMPATIBLE_CHAT_PROVIDERS } from "./capabilities/chat/compatible-providers.js";

export type PlatformEnv = Record<string, unknown>;

export type PlatformEnvKeyGroups = string[][];

function hasEnvValue(env: PlatformEnv, key: string): boolean {
  const value = env[key];

  return typeof value === "string" && value.trim().length > 0;
}

const EMPTY_GROUPS: PlatformEnvKeyGroups = [];

function single(key: string): PlatformEnvKeyGroups {
  return [[key]];
}

function compatibleProviderEnvKeys(): Record<string, PlatformEnvKeyGroups> {
  return Object.fromEntries(
    Object.entries(COMPATIBLE_CHAT_PROVIDERS).flatMap(([name, { aliases = [], apiKey }]) =>
      [name, ...aliases].map((id) => [id, single(apiKey)]),
    ),
  );
}

export const PROVIDER_PLATFORM_ENV_KEYS: Record<string, PlatformEnvKeyGroups> = {
  ...compatibleProviderEnvKeys(),
  anthropic: single("ANTHROPIC_API_KEY"),
  "azure-openai": single("AZURE_API_KEY"),
  azure: single("AZURE_API_KEY"),
  bedrock: [["BEDROCK_AWS_ACCESS_KEY", "BEDROCK_AWS_SECRET_KEY"]],
  "aws-bedrock": [["BEDROCK_AWS_ACCESS_KEY", "BEDROCK_AWS_SECRET_KEY"]],
  "bedrock-mantle": single("BEDROCK_MANTLE_API_KEY"),
  cartesia: single("CARTESIA_API_KEY"),
  certesia: single("CARTESIA_API_KEY"),
  cohere: single("COHERE_API_KEY"),
  elevenlabs: single("ELEVENLABS_API_KEY"),
  fal: single("FAL_KEY"),
  "github-models": single("GITHUB_MODELS_API_TOKEN"),
  github: single("GITHUB_MODELS_API_TOKEN"),
  "github-copilot": single("GITHUB_COPILOT_TOKEN"),
  "google-ai-studio": single("GOOGLE_STUDIO_API_KEY"),
  google: single("GOOGLE_STUDIO_API_KEY"),
  googleai: single("GOOGLE_STUDIO_API_KEY"),
  "google-vertex": single("GOOGLE_VERTEX_API_KEY"),
  vertex: single("GOOGLE_VERTEX_API_KEY"),
  greenpt: single("GREENPT_API_KEY"),
  huggingface: single("HUGGINGFACE_TOKEN"),
  ideogram: single("IDEOGRAM_API_KEY"),
  inception: single("INCEPTION_API_KEY"),
  "kimi-for-coding": single("KIMI_API_KEY"),
  "kimi-coding": single("KIMI_API_KEY"),
  mistral: single("MISTRAL_API_KEY"),
  openai: single("OPENAI_API_KEY"),
  gpt: single("OPENAI_API_KEY"),
  "perplexity-agent": single("PERPLEXITY_API_KEY"),
  polly: [
    ["POLLY_ACCESS_KEY_ID", "POLLY_SECRET_ACCESS_KEY"],
    ["BEDROCK_AWS_ACCESS_KEY", "BEDROCK_AWS_SECRET_KEY"],
  ],
  "polychat-sandbox": EMPTY_GROUPS,
  "agent-harness": EMPTY_GROUPS,
  replicate: single("REPLICATE_API_TOKEN"),
  sagemaker: [["SAGEMAKER_AWS_ACCESS_KEY", "SAGEMAKER_AWS_SECRET_KEY"]],
  "aws-sagemaker-runtime": [["SAGEMAKER_AWS_ACCESS_KEY", "SAGEMAKER_AWS_SECRET_KEY"]],
  thinkingmachines: single("TINKER_API_KEY"),
  tinker: single("TINKER_API_KEY"),
  typesafe: single("TYPESAFE_API_KEY"),
  "typesafe-ai": single("TYPESAFE_API_KEY"),
  jev: single("TYPESAFE_API_KEY"),
  workers: [["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_KEY"]],
  "workers-ai": [["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_KEY"]],
  "cloudflare-ai-gateway": [
    ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_GATEWAY_ID"],
  ],
  databricks: [["DATABRICKS_HOST", "DATABRICKS_TOKEN"]],
  gitlab: single("GITLAB_TOKEN"),
  "sap-ai-core": [["AICORE_SERVICE_KEY", "AICORE_DEPLOYMENT_ID"]],
  "snowflake-cortex": [["SNOWFLAKE_ACCOUNT", "SNOWFLAKE_CORTEX_PAT"]],
  watsonx: [["WATSONX_AI_APIKEY", "WATSONX_AI_PROJECT_ID"]],
};

export function getProviderPlatformEnvKeys(providerId: string): PlatformEnvKeyGroups | undefined {
  return PROVIDER_PLATFORM_ENV_KEYS[providerId];
}

const PROVIDER_PLATFORM_BINDINGS: Record<string, string[]> = {
  workers: ["AI"],
  "workers-ai": ["AI"],
  "cloudflare-ai-gateway": ["AI"],
};

export function isProviderPlatformEnabled(providerId: string, env: PlatformEnv): boolean {
  const bindings = PROVIDER_PLATFORM_BINDINGS[providerId];

  if (bindings?.some((key) => Boolean(env[key]))) {
    return true;
  }

  const groups = PROVIDER_PLATFORM_ENV_KEYS[providerId];

  if (!groups) {
    return false;
  }

  if (groups.length === 0) {
    return true;
  }

  return groups.some((keys) => keys.every((key) => hasEnvValue(env, key)));
}

export function getPlatformEnabledProviders(env: PlatformEnv): Set<string> {
  const enabled = new Set<string>();

  for (const providerId of Object.keys(PROVIDER_PLATFORM_ENV_KEYS)) {
    if (isProviderPlatformEnabled(providerId, env)) {
      enabled.add(providerId);
    }
  }

  return enabled;
}
