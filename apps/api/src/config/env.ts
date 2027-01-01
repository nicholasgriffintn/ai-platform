import type {
  Ai,
  D1Database,
  KVNamespace,
  Queue,
  RateLimit,
  Vectorize,
  SendEmail,
} from "@cloudflare/workers-types";
import type { TelemetryStream } from "@ngriffin_uk/polychat-ai-telemetry";
import type { TaskMessage } from "@ngriffin_uk/polychat-ai-workflows";
import type { FlagshipBinding } from "@ngriffin_uk/polychat-library-flags";
import type { AgentHarnessRpc, TaskType } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import z from "zod/v4";

import type { DurableObjectBinding } from "~/infrastructure/durable-objects/client";
import type { ConversationCoordinatorRpc } from "~/modules/conversations/infrastructure/coordinator/object";
import type { MachineRunCoordinatorRpc } from "~/modules/machines/infrastructure/run-coordinator";
import type { RealtimeProxyCoordinatorRpc } from "~/modules/realtime/infrastructure/proxy-coordinator/object";
import type { SandboxRunCoordinatorRpc } from "~/modules/sandbox/infrastructure/run-coordinator/object";
import type { SiteRuntimeRpc } from "~/modules/sites/infrastructure/runtime";
import type { UserSyncCoordinatorRpc } from "~/modules/sync/infrastructure/coordinator/object";

export type { CredentialAuthority } from "@ngriffin_uk/polychat-ai-models";

const binding = <T>() =>
  z.custom<T>((value) => value !== undefined && value !== null, "binding is not configured");

const required = (example: string) => z.string().trim().min(1, "must be set").meta({ example });
const text = (example?: string) => z.string().optional().meta({ example });
const matching = (pattern: RegExp, message: string, example?: string) =>
  z.string().regex(pattern, message).optional().meta({ example });
const flag = (example?: string) =>
  matching(/^(1|true|yes|on|0|false|no|off)?$/i, "must be true or false", example);
const wholeNumber = () => matching(/^\d*$/, "must be a whole number");
const url = () => z.union([z.literal(""), z.url("must be a URL")]).optional();
const passReference = (field = "api_key") => text(`pass://VAULT_SHARE_ID/ITEM_ID/${field}`);

const bindings = {
  AI: binding<Ai>().optional(),
  DB: binding<D1Database>(),
  CACHE: binding<KVNamespace>(),
  VECTOR_DB: binding<Vectorize>(),
  PRIVATE_ASSETS_BUCKET: binding<any>(),
  WATCHING_VECTORS: binding<Vectorize>().optional(),
  DISCOVER_ARTICLE_VECTORS: binding<Vectorize>().optional(),
  DISCOVER_STORY_VECTORS: binding<Vectorize>().optional(),
  TELEMETRY_STREAM: binding<TelemetryStream>().optional(),
  TASK_WORKFLOW: binding<Workflow<TaskMessage<TaskType>>>().optional(),
  USAGE_QUEUE: binding<Queue>().optional(),
  SEND_EMAIL: binding<SendEmail>().optional(),
  LOADER: binding<WorkerLoader>().optional(),
  FLAGS: binding<FlagshipBinding>().optional(),
  SANDBOX_WORKER: binding<Fetcher>().optional(),
  AGENT_WORKER: binding<Fetcher & AgentHarnessRpc>().optional(),
  SITES_RUNTIME: binding<DurableObjectBinding<SiteRuntimeRpc>>().optional(),
  SANDBOX_RUN_COORDINATOR: binding<DurableObjectBinding<SandboxRunCoordinatorRpc>>().optional(),
  MACHINE_RUN_COORDINATOR: binding<DurableObjectBinding<MachineRunCoordinatorRpc>>().optional(),
  CONVERSATION_COORDINATOR: binding<DurableObjectBinding<ConversationCoordinatorRpc>>().optional(),
  USER_SYNC_COORDINATOR: binding<DurableObjectBinding<UserSyncCoordinatorRpc>>().optional(),
  REALTIME_PROXY_COORDINATOR:
    binding<DurableObjectBinding<RealtimeProxyCoordinatorRpc>>().optional(),
  FREE_RATE_LIMITER: binding<RateLimit>().optional(),
  PRO_RATE_LIMITER: binding<RateLimit>().optional(),
  IP_RATE_LIMITER: binding<RateLimit>().optional(),
  PROVENANCE_RATE_LIMITER: binding<RateLimit>().optional(),
};

const requiredSecrets = {
  JWT_SECRET: required("<JWT_SECRET>"),
  EMBEDDING_SCOPE_SECRET: z
    .string()
    .min(32, "must be at least 32 characters")
    .meta({ example: "<STABLE_RANDOM_SECRET_AT_LEAST_32_CHARACTERS>" }),
  PRIVATE_KEY: required("<BASE64_ENCODED_32_BYTE_KEY>"),
};

const workerSettings = {
  ENV: z.enum(["development", "preview", "production"]),
  ACCOUNT_ID: z.string().trim().min(1, "must be set"),
  APP_BASE_URL: z.url("must be a URL"),
  API_BASE_URL: z.url("must be a URL"),
  PRIVATE_ASSETS_BUCKET_NAME: z.string().trim().min(1, "must be set"),
  LOG_LEVEL: matching(
    /^(trace|debug|info|warn|error)?$/i,
    "must be trace, debug, info, warn or error",
  ),
  SENTRY_DSN: url(),
  SES_EMAIL_FROM: text(),
  EMAIL_INBOUND_ADDRESS: text(),
  APPLE_IOS_CLIENT_ID: text(),
  APPLE_WEB_CLIENT_ID: text(),
  APNS_TOPIC: text(),
  AGE_GATE_ENABLED: flag(),
  REQUIRE_CAPTCHA_SECRET_KEY: flag(),
  MEMORY_SYNTHESIS_ENABLED: flag(),
  TRAINING_QUALITY_SCORING_ENABLED: flag(),
  AI_OBSERVABILITY_ENABLED: flag(),
  DISCOVER_BACKGROUND_SYNC_ENABLED: flag(),
  COMPOSIO_USER_NAMESPACE: text(),
  DESKTOP_RELEASES_REPOSITORY: text(),
  PASHI_URL: url(),
  REALTIME_MAX_SESSION_SECONDS: wholeNumber(),
};

const sandboxSettings = {
  SANDBOX_PREVIEW_HOST: text(),
  SANDBOX_API_BASE_URL: url(),
  SANDBOX_DEFAULT_TIMEOUT_SECONDS: wholeNumber(),
  SANDBOX_MAX_TIMEOUT_SECONDS: wholeNumber(),
  SANDBOX_MAX_CONCURRENT_RUNS: wholeNumber(),
  SANDBOX_MAX_RUNS_PER_DAY: wholeNumber(),
  SANDBOX_MAX_RUN_STARTS_PER_MINUTE: wholeNumber(),
  SANDBOX_ALLOWED_MODELS: text(),
  SANDBOX_BLOCKED_MODELS: text(),
};

const cloudflareServices = {
  AI_GATEWAY_TOKEN: text("<AI_GATEWAY_TOKEN>"),
  ASSETS_BUCKET_ACCESS_KEY_ID: text(),
  ASSETS_BUCKET_SECRET_ACCESS_KEY: text(),
  BROWSER_RENDERING_API_KEY: passReference(),
  CLOUDFLARE_ANALYTICS_API_TOKEN: text(),
  CLOUDFLARE_WEB_SEARCH_TOKEN: text(),
  CLOUDFLARE_WEB_SEARCH_PROVIDER: text(),
  CLOUDFLARE_WEB_SEARCH_BYOK_ALIAS: text(),
  CLOUDFLARE_AI_SEARCH_TOKEN: text(),
  CLOUDFLARE_AI_SEARCH_NAMESPACE: text(),
  CLOUDFLARE_AI_SEARCH_INSTANCE: text(),
};

const accountServices = {
  GITHUB_CLIENT_ID: text(),
  GITHUB_CLIENT_SECRET: text(),
  GITHUB_APP_ID: text(),
  GITHUB_APP_PRIVATE_KEY: text(),
  GITHUB_APP_WEBHOOK_SECRET: text(),
  GITHUB_APP_INSTALL_URL: text(),
  GITHUB_APP_SLUG: text(),
  DESKTOP_RELEASES_TOKEN: text(),
  HCAPTCHA_SECRET_KEY: text(),
  HCAPTCHA_SITE_KEY: text(),
  STRIPE_SECRET_KEY: text(),
  STRIPE_WEBHOOK_SECRET: text(),
  PROVENANCE_SIGNING_KEY: text(),
  COMPOSIO_API_KEY: text(),
  COMPOSIO_WEBHOOK_SECRET: text(),
};

const messagingServices = {
  APNS_KEY_ID: text(),
  APNS_TEAM_ID: text(),
  APNS_PRIVATE_KEY: text(),
  TASK_NOTIFICATION_PROVIDER_URL: url(),
  TASK_NOTIFICATION_PROVIDER_TOKEN: text(),
  WEB_PUSH_PUBLIC_KEY: text(),
  SLACK_SIGNING_SECRET: text(),
  SLACK_BOT_TOKEN: text(),
  TELEGRAM_WEBHOOK_SECRET: text(),
  TELEGRAM_BOT_TOKEN: text(),
};

const modelProviders = {
  AICORE_SERVICE_KEY: passReference(),
  AMAZON_NOVA_API_KEY: passReference(),
  ANTHROPIC_API_KEY: passReference(),
  AZURE_API_KEY: passReference(),
  BASETEN_API_KEY: passReference(),
  BEDROCK_AWS_ACCESS_KEY: passReference("aws_access_key"),
  BEDROCK_AWS_SECRET_KEY: passReference("aws_secret_key"),
  BEDROCK_MANTLE_API_KEY: passReference(),
  BOUNDLESS_API_KEY: passReference(),
  CARTESIA_API_KEY: passReference(),
  CEREBRAS_API_KEY: passReference(),
  CHUTES_API_KEY: passReference(),
  CLOUDFLARE_API_KEY: passReference(),
  CLOUDFLARE_API_TOKEN: passReference(),
  COHERE_API_KEY: passReference(),
  CORTECS_API_KEY: passReference(),
  CRUSOE_API_KEY: passReference(),
  DASHSCOPE_API_KEY: passReference(),
  DATABRICKS_TOKEN: passReference(),
  DEEPINFRA_API_KEY: passReference(),
  DEEPSEEK_API_KEY: passReference(),
  DIGITALOCEAN_ACCESS_TOKEN: passReference(),
  EDENAI_API_KEY: passReference(),
  ELEVENLABS_API_KEY: passReference(),
  FAL_KEY: passReference(),
  FIREWORKS_API_KEY: passReference(),
  GITHUB_COPILOT_TOKEN: passReference(),
  GITHUB_MODELS_API_TOKEN: passReference("api_token"),
  GITLAB_TOKEN: passReference(),
  GOOGLE_STUDIO_API_KEY: passReference(),
  GOOGLE_VERTEX_API_KEY: passReference(),
  GREENPT_API_KEY: passReference(),
  GROK_API_KEY: passReference(),
  GROQ_API_KEY: passReference(),
  HELICONE_API_KEY: passReference(),
  HETZNER_API_KEY: passReference(),
  HUGGINGFACE_TOKEN: passReference(),
  HYPERBOLIC_API_KEY: passReference(),
  IDEOGRAM_API_KEY: passReference(),
  INCEPTION_API_KEY: passReference(),
  INFERENCE_API_KEY: passReference(),
  IOINTELLIGENCE_API_KEY: passReference(),
  KILO_API_KEY: passReference(),
  KIMI_API_KEY: passReference(),
  LUCIDQUERY_API_KEY: passReference(),
  META_MODEL_API_KEY: passReference(),
  MINIMAX_API_KEY: passReference(),
  MISTRAL_API_KEY: passReference(),
  MODAL_PROXY_TOKEN: passReference(),
  MOONSHOT_API_KEY: passReference(),
  MORPH_API_KEY: passReference(),
  NEARAI_API_KEY: passReference(),
  NEBIUS_API_KEY: passReference(),
  NOVITA_API_KEY: passReference(),
  NVIDIA_API_KEY: passReference(),
  OCI_GENAI_API_KEY: passReference(),
  OLLAMA_CLOUD_API_KEY: passReference(),
  OPENAI_API_KEY: passReference(),
  OPENCODE_API_KEY: passReference(),
  OPENCODE_GO_API_KEY: passReference(),
  OPENROUTER_API_KEY: passReference(),
  OVHCLOUD_API_KEY: passReference(),
  PHALA_AI_API_KEY: passReference(),
  POE_API_KEY: passReference(),
  POLLY_ACCESS_KEY_ID: passReference("access_key_id"),
  POLLY_SECRET_ACCESS_KEY: passReference("secret_access_key"),
  POOLSIDE_API_KEY: passReference(),
  REGOLO_API_KEY: passReference(),
  REPLICATE_API_TOKEN: passReference(),
  REQUESTY_API_KEY: passReference(),
  SAGEMAKER_AWS_ACCESS_KEY: passReference("aws_access_key"),
  SAGEMAKER_AWS_SECRET_KEY: passReference("aws_secret_key"),
  SAKANA_API_KEY: passReference(),
  SAMBANOVA_API_KEY: passReference(),
  SCALEWAY_API_KEY: passReference(),
  SILICONFLOW_API_KEY: passReference(),
  SNOWFLAKE_CORTEX_PAT: passReference(),
  STANDARDCOMPUTE_API_KEY: passReference(),
  THEGRID_API_KEY: passReference(),
  TINFOIL_API_KEY: passReference(),
  TINKER_API_KEY: passReference(),
  TOGETHER_AI_API_KEY: passReference(),
  TYPESAFE_API_KEY: passReference(),
  UPSTAGE_API_KEY: passReference(),
  VENICE_API_KEY: passReference(),
  VERCEL_AI_GATEWAY_API_KEY: passReference(),
  VULTR_API_KEY: passReference(),
  WATSONX_AI_APIKEY: passReference(),
  ZAI_API_KEY: passReference(),
};

const modelProviderSettings = {
  AICORE_DEPLOYMENT_ID: text(),
  AICORE_RESOURCE_GROUP: text(),
  AWS_REGION: text(),
  AZURE_API_VERSION: text(),
  AZURE_RESOURCE_NAME: text(),
  BEDROCK_AWS_REGION: text(),
  BEDROCK_MANTLE_AWS_REGION: text(),
  CLOUDFLARE_ACCOUNT_ID: text(),
  CLOUDFLARE_GATEWAY_ID: text(),
  DASHSCOPE_BASE_URL: url(),
  DATABRICKS_HOST: text(),
  EMBEDDINGS_OUTPUT_BUCKET: text(),
  EMBEDDINGS_OUTPUT_BUCKET_OWNER: text(),
  GITLAB_AI_GATEWAY_URL: url(),
  GITLAB_INSTANCE_URL: url(),
  OCI_GENAI_BASE_URL: url(),
  S3VECTORS_AWS_ACCESS_KEY: text(),
  S3VECTORS_AWS_SECRET_KEY: text(),
  SHIELDSTRAL_BASE_URL: url(),
  SHIELDSTRAL_API_KEY: text(),
  SHIELDSTRAL_MODEL: text(),
  SHIELDSTRAL_POLICY: text(),
  SHIELDSTRAL_POLICY_VERSION: text(),
  SHIELDSTRAL_THRESHOLD: text(),
  SNOWFLAKE_ACCOUNT: text(),
  TYPESAFE_BASE_URL: url(),
  WATSONX_AI_PROJECT_ID: text(),
  WATSONX_REGION: text(),
};

const searchAndCatalogues = {
  ARTIFICIAL_ANALYSIS_API_KEY: passReference(),
  EXA_API_KEY: passReference(),
  PARALLEL_API_KEY: passReference(),
  PERPLEXITY_API_KEY: passReference(),
  SERPER_API_KEY: passReference(),
  TAVILY_API_KEY: passReference(),
  TMDB_API_TOKEN: passReference("api_token"),
  OMDB_API_KEY: passReference(),
  MAL_CLIENT_ID: passReference("client_id"),
  KINOCHECK_API_KEY: passReference(),
  TRAKT_CLIENT_ID: passReference("client_id"),
};

const envSchema = z.object({
  ...bindings,
  ...requiredSecrets,
  ...workerSettings,
  ...sandboxSettings,
  ...cloudflareServices,
  ...accountServices,
  ...messagingServices,
  ...modelProviders,
  ...modelProviderSettings,
  ...searchAndCatalogues,
});

export const envVariableGroups = {
  "Required secrets": requiredSecrets,
  "Worker settings (wrangler.json sets these; uncomment to override)": workerSettings,
  "Sandbox settings": sandboxSettings,
  "Cloudflare services": cloudflareServices,
  "Accounts, billing and connectors": accountServices,
  "Notifications and channels": messagingServices,
  "Model provider credentials": modelProviders,
  "Model provider settings": modelProviderSettings,
  "Search and media catalogues": searchAndCatalogues,
};

export type IEnv = z.infer<typeof envSchema>;

export function requireAiBinding(env: IEnv): Ai {
  if (!env.AI) {
    throw new AssistantError(
      "This feature requires the platform AI binding, which is not configured",
      ErrorType.CONFIGURATION_ERROR,
      503,
    );
  }

  return env.AI;
}

let validated = false;

export function assertValidEnv(env: unknown): void {
  if (validated) {
    return;
  }

  const result = envSchema.safeParse(env);

  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );

    throw new Error(`Invalid API environment:\n- ${problems.join("\n- ")}`);
  }

  validated = true;
}
