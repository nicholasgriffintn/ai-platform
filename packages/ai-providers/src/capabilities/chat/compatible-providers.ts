export type CompatibleChatEndpoint =
  | {
      /** Base URL; `${ENV_KEY}` placeholders are interpolated from the platform env per request. */
      url: string;
      baseUrlEnvKey?: string;
    }
  | { gateway: "compat" | "native"; path: string };

export interface CompatibleChatProviderDefinition {
  vendor: string;
  apiKey: string;
  endpoint: CompatibleChatEndpoint;
  directBaseUrl?: string;
  aliases?: readonly string[];
  categories?: readonly string[];
  tags?: readonly string[];
  apiKeyHeader?: string;
  body?: Readonly<Record<string, unknown>>;
  sendsReasoningEffort?: boolean;
  textSystemPrompt?: boolean;
}

export const COMPATIBLE_CHAT_PROVIDERS: Readonly<Record<string, CompatibleChatProviderDefinition>> =
  {
    nova: {
      vendor: "Amazon",
      apiKey: "AMAZON_NOVA_API_KEY",
      endpoint: { url: "https://api.nova.amazon.com/v1" },
    },
    chutes: {
      vendor: "Chutes",
      apiKey: "CHUTES_API_KEY",
      endpoint: { url: "https://llm.chutes.ai/v1" },
    },
    deepinfra: {
      vendor: "DeepInfra",
      apiKey: "DEEPINFRA_API_KEY",
      endpoint: { url: "https://api.deepinfra.com/v1/openai" },
      sendsReasoningEffort: true,
    },
    deepseek: {
      vendor: "DeepSeek",
      apiKey: "DEEPSEEK_API_KEY",
      endpoint: { gateway: "compat", path: "chat/completions" },
      directBaseUrl: "https://api.deepseek.com/v1",
    },
    fireworks: {
      vendor: "Fireworks AI",
      apiKey: "FIREWORKS_API_KEY",
      endpoint: { url: "https://api.fireworks.ai/inference/v1" },
    },
    grok: {
      vendor: "xAI",
      apiKey: "GROK_API_KEY",
      endpoint: { gateway: "compat", path: "v1/chat/completions" },
      directBaseUrl: "https://api.x.ai",
      tags: ["reasoning"],
    },
    groq: {
      vendor: "Groq",
      apiKey: "GROQ_API_KEY",
      endpoint: { gateway: "compat", path: "chat/completions" },
      directBaseUrl: "https://api.groq.com/openai/v1",
      tags: ["fast"],
      sendsReasoningEffort: true,
      textSystemPrompt: true,
    },
    hyperbolic: {
      vendor: "Hyperbolic",
      apiKey: "HYPERBOLIC_API_KEY",
      endpoint: { url: "https://api.hyperbolic.xyz/v1" },
    },
    inference: {
      vendor: "Replicate",
      apiKey: "INFERENCE_API_KEY",
      endpoint: { url: "https://api.inference.net/v1" },
      tags: ["router"],
    },
    morph: {
      vendor: "Morph",
      apiKey: "MORPH_API_KEY",
      endpoint: { url: "https://api.morphllm.com/v1" },
    },
    openrouter: {
      vendor: "OpenRouter",
      apiKey: "OPENROUTER_API_KEY",
      endpoint: { gateway: "native", path: "v1/chat/completions" },
      directBaseUrl: "https://openrouter.ai/api",
      tags: ["meta"],
      body: { usage: { include: true } },
      sendsReasoningEffort: true,
    },
    parallel: {
      vendor: "Parallel",
      apiKey: "PARALLEL_API_KEY",
      endpoint: { gateway: "compat", path: "chat/completions" },
      directBaseUrl: "https://api.parallel.ai/v1beta",
      apiKeyHeader: "x-api-key",
      textSystemPrompt: true,
    },
    "perplexity-ai": {
      vendor: "Perplexity",
      apiKey: "PERPLEXITY_API_KEY",
      endpoint: { gateway: "compat", path: "chat/completions" },
      directBaseUrl: "https://api.perplexity.ai",
      aliases: ["perplexity"],
      categories: ["chat", "search"],
    },
    cerebras: {
      vendor: "Cerebras",
      apiKey: "CEREBRAS_API_KEY",
      endpoint: { gateway: "native", path: "chat/completions" },
      directBaseUrl: "https://api.cerebras.ai/v1",
      categories: ["chat", "audio"],
    },
    requesty: {
      vendor: "Requesty",
      apiKey: "REQUESTY_API_KEY",
      endpoint: { url: "https://router.requesty.ai/v1" },
      sendsReasoningEffort: true,
    },
    "together-ai": {
      vendor: "Together AI",
      apiKey: "TOGETHER_AI_API_KEY",
      endpoint: { url: "https://api.together.xyz/v1" },
      aliases: ["together"],
    },
    upstage: {
      vendor: "Upstage",
      apiKey: "UPSTAGE_API_KEY",
      endpoint: { url: "https://api.upstage.ai/v1" },
    },
    vercel: {
      vendor: "Vercel",
      apiKey: "VERCEL_AI_GATEWAY_API_KEY",
      endpoint: { url: "https://ai-gateway.vercel.sh/v1" },
      aliases: ["vercel-gateway"],
      sendsReasoningEffort: true,
    },
    exa: {
      vendor: "Exa",
      apiKey: "EXA_API_KEY",
      endpoint: { url: "https://api.exa.ai" },
      categories: ["chat", "research"],
      textSystemPrompt: true,
    },
    opencode: {
      vendor: "OpenCode",
      apiKey: "OPENCODE_API_KEY",
      endpoint: { url: "https://opencode.ai/zen/v1" },
      sendsReasoningEffort: true,
    },
    "opencode-go": {
      vendor: "OpenCode Go",
      apiKey: "OPENCODE_GO_API_KEY",
      endpoint: { url: "https://opencode.ai/zen/go/v1" },
      sendsReasoningEffort: true,
    },
    cortecs: {
      vendor: "Cortecs",
      apiKey: "CORTECS_API_KEY",
      endpoint: { url: "https://api.cortecs.ai/v1" },
      sendsReasoningEffort: true,
    },
    poolside: {
      vendor: "Poolside",
      apiKey: "POOLSIDE_API_KEY",
      endpoint: { url: "https://inference.poolside.ai/v1" },
      tags: ["coding"],
    },
    hetzner: {
      vendor: "Hetzner",
      apiKey: "HETZNER_API_KEY",
      endpoint: { url: "https://inference.hetzner.com/api/v1" },
      tags: ["free"],
    },
    alibaba: {
      vendor: "Alibaba",
      apiKey: "DASHSCOPE_API_KEY",
      endpoint: {
        url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
        baseUrlEnvKey: "DASHSCOPE_BASE_URL",
      },
      aliases: ["dashscope", "qwen"],
      tags: ["qwen"],
    },
    zai: {
      vendor: "Z.AI",
      apiKey: "ZAI_API_KEY",
      endpoint: { url: "https://api.z.ai/api/paas/v4" },
      aliases: ["z-ai"],
      tags: ["glm"],
    },
    moonshot: {
      vendor: "Moonshot AI",
      apiKey: "MOONSHOT_API_KEY",
      endpoint: { url: "https://api.moonshot.ai/v1" },
      aliases: ["moonshotai", "kimi"],
      tags: ["kimi"],
    },
    minimax: {
      vendor: "MiniMax",
      apiKey: "MINIMAX_API_KEY",
      endpoint: { url: "https://api.minimax.io/v1" },
    },
    "ollama-cloud": {
      vendor: "Ollama",
      apiKey: "OLLAMA_CLOUD_API_KEY",
      endpoint: { url: "https://ollama.com/v1" },
    },
    meta: {
      vendor: "Meta",
      apiKey: "META_MODEL_API_KEY",
      endpoint: { url: "https://api.meta.ai/v1" },
      tags: ["muse"],
    },
    lucidquery: {
      vendor: "LucidQuery",
      apiKey: "LUCIDQUERY_API_KEY",
      endpoint: { url: "https://api.lucidquery.com/v1" },
    },
    ovhcloud: {
      vendor: "OVHcloud",
      apiKey: "OVHCLOUD_API_KEY",
      endpoint: { url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1" },
      aliases: ["ovh"],
    },
    "regolo-ai": {
      vendor: "Regolo AI",
      apiKey: "REGOLO_API_KEY",
      endpoint: { url: "https://api.regolo.ai/v1" },
      aliases: ["regolo"],
    },
    sakana: {
      vendor: "Sakana AI",
      apiKey: "SAKANA_API_KEY",
      endpoint: { url: "https://api.sakana.ai/v1" },
    },
    standardcompute: {
      vendor: "Standard Compute",
      apiKey: "STANDARDCOMPUTE_API_KEY",
      endpoint: { url: "https://api.stdcmpt.com/v1" },
    },
    "the-grid-ai": {
      vendor: "The Grid AI",
      apiKey: "THEGRID_API_KEY",
      endpoint: { url: "https://api.thegrid.ai/v1" },
      aliases: ["thegrid"],
    },
    kilo: {
      vendor: "Kilo",
      apiKey: "KILO_API_KEY",
      endpoint: { url: "https://api.kilo.ai/api/gateway" },
    },
    nebius: {
      vendor: "Nebius",
      apiKey: "NEBIUS_API_KEY",
      endpoint: { url: "https://api.tokenfactory.nebius.com/v1" },
    },
    baseten: {
      vendor: "Baseten",
      apiKey: "BASETEN_API_KEY",
      endpoint: { url: "https://inference.baseten.co/v1" },
    },
    nvidia: {
      vendor: "NVIDIA",
      apiKey: "NVIDIA_API_KEY",
      endpoint: { url: "https://integrate.api.nvidia.com/v1" },
      aliases: ["nvidia-nim"],
    },
    sambanova: {
      vendor: "SambaNova",
      apiKey: "SAMBANOVA_API_KEY",
      endpoint: { url: "https://api.sambanova.ai/v1" },
    },
    siliconflow: {
      vendor: "SiliconFlow",
      apiKey: "SILICONFLOW_API_KEY",
      endpoint: { url: "https://api.siliconflow.com/v1" },
    },
    "novita-ai": {
      vendor: "Novita AI",
      apiKey: "NOVITA_API_KEY",
      endpoint: { url: "https://api.novita.ai/openai" },
    },
    digitalocean: {
      vendor: "DigitalOcean",
      apiKey: "DIGITALOCEAN_ACCESS_TOKEN",
      endpoint: { url: "https://inference.do-ai.run/v1" },
    },
    crusoe: {
      vendor: "Crusoe",
      apiKey: "CRUSOE_API_KEY",
      endpoint: { url: "https://api.inference.crusoecloud.com/v1" },
    },
    scaleway: {
      vendor: "Scaleway",
      apiKey: "SCALEWAY_API_KEY",
      endpoint: { url: "https://api.scaleway.ai/v1" },
    },
    modal: {
      vendor: "Modal",
      apiKey: "MODAL_PROXY_TOKEN",
      endpoint: { url: "https://inference.us-west.modal.direct/v1" },
    },
    venice: {
      vendor: "Venice AI",
      apiKey: "VENICE_API_KEY",
      endpoint: { url: "https://api.venice.ai/api/v1" },
    },
    phala: {
      vendor: "Phala",
      apiKey: "PHALA_AI_API_KEY",
      endpoint: { url: "https://inference.phala.com/v1" },
    },
    oci: {
      vendor: "Oracle",
      apiKey: "OCI_GENAI_API_KEY",
      endpoint: {
        url: "https://inference.generativeai.us-chicago-1.oci.oraclecloud.com/openai/v1",
        baseUrlEnvKey: "OCI_GENAI_BASE_URL",
      },
    },
    vultr: {
      vendor: "Vultr",
      apiKey: "VULTR_API_KEY",
      endpoint: { url: "https://api.vultrinference.com/v1" },
    },
    tinfoil: {
      vendor: "Tinfoil",
      apiKey: "TINFOIL_API_KEY",
      endpoint: { url: "https://inference.tinfoil.sh/v1" },
    },
    nearai: {
      vendor: "NEAR AI",
      apiKey: "NEARAI_API_KEY",
      endpoint: { url: "https://cloud-api.near.ai/v1" },
    },
    poe: {
      vendor: "Poe",
      apiKey: "POE_API_KEY",
      endpoint: { url: "https://api.poe.com/v1" },
      tags: ["multi-provider"],
    },
    edenai: {
      vendor: "Eden AI",
      apiKey: "EDENAI_API_KEY",
      endpoint: { url: "https://api.edenai.run/v3" },
      tags: ["multi-provider"],
    },
    helicone: {
      vendor: "Helicone",
      apiKey: "HELICONE_API_KEY",
      endpoint: { url: "https://ai-gateway.helicone.ai/v1" },
      tags: ["multi-provider"],
    },
    "io-net": {
      vendor: "IO.NET",
      apiKey: "IOINTELLIGENCE_API_KEY",
      endpoint: { url: "https://api.intelligence.io.solutions/api/v1" },
    },
    boundless: {
      vendor: "Boundless",
      apiKey: "BOUNDLESS_API_KEY",
      endpoint: { url: "https://api.inference.boundless.network/v1" },
    },
    databricks: {
      vendor: "Databricks",
      apiKey: "DATABRICKS_TOKEN",
      endpoint: { url: "https://${DATABRICKS_HOST}/ai-gateway/mlflow/v1" },
    },
    "snowflake-cortex": {
      vendor: "Snowflake",
      apiKey: "SNOWFLAKE_CORTEX_PAT",
      endpoint: { url: "https://${SNOWFLAKE_ACCOUNT}.snowflakecomputing.com/api/v2/cortex/v1" },
    },
  };
