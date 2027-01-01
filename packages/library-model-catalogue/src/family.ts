import { slugify } from "@ngriffin_uk/polychat-utility-core";

const KNOWN_FAMILIES = [
  "claude-opus",
  "claude-sonnet",
  "claude-haiku",
  "claude",
  "gpt",
  "gemini",
  "gemma",
  "deepseek",
  "qwen",
  "llama",
  "mistral",
  "mixtral",
  "grok",
  "glm",
  "kimi",
  "minimax",
  "whisper",
  "flux",
  "stable-diffusion",
  "nova",
  "command",
  "jamba",
  "phi",
  "nemotron",
  "olmo",
  "seed",
  "solar",
  "vidu",
  "veo",
  "kling",
  "sora",
  "ideogram",
  "pixart",
];

export function inferModelFamily(modelId: string, provider: string): string {
  const name = modelId.toLowerCase();

  return KNOWN_FAMILIES.find((family) => name.includes(family)) ?? `${provider}/${modelId}`;
}

export function sharedModelKey(family: string, name: string): string {
  return `${family}/${slugify(name)}`;
}
