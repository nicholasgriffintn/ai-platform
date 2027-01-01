import { capitaliseFirst, titleCaseSlug } from "@ngriffin_uk/polychat-utility-core";

const UPPERCASE_MODEL_SEGMENTS = new Set(["gpt", "glm", "oss", "tts", "ai", "o", "qvq", "mai"]);

const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  "cloudflare-ai-gateway": "Cloudflare AI Gateway",
  deepseek: "DeepSeek",
  deepinfra: "DeepInfra",
  digitalocean: "DigitalOcean",
  edenai: "Eden AI",
  elevenlabs: "ElevenLabs",
  gitlab: "GitLab Duo",
  "google-ai-studio": "Google AI Studio",
  greenpt: "GreenPT",
  "io-net": "IO.NET",
  lmstudio: "LM Studio",
  minimax: "MiniMax",
  nearai: "NEAR AI",
  "novita-ai": "Novita AI",
  oci: "OCI Generative AI",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  sambanova: "SambaNova",
  "sap-ai-core": "SAP AI Core",
  siliconflow: "SiliconFlow",
  typesafe: "TypeSafe",
  venice: "Venice AI",
  "web-llm": "WebLLM",
  "workers-ai": "Workers AI",
  watsonx: "watsonx.ai",
  xai: "xAI",
  zai: "Z.ai",
};

export function formatProviderLabel(provider: string) {
  return PROVIDER_LABELS[provider] ?? titleCaseSlug(provider);
}

export function formatModelFamilyLabel(family: string) {
  return family
    .split(/[-_]/g)
    .filter(Boolean)
    .map((segment) =>
      UPPERCASE_MODEL_SEGMENTS.has(segment.toLowerCase())
        ? segment.toUpperCase()
        : capitaliseFirst(segment),
    )
    .join(" ");
}
