import { COMPATIBLE_CHAT_PROVIDERS } from "../capabilities/chat/compatible-providers.js";
import { AnthropicProvider } from "../capabilities/chat/providers/anthropic.js";
import { AzureOpenAIProvider } from "../capabilities/chat/providers/azure.js";
import type { AIProvider } from "../capabilities/chat/providers/base.js";
import { BedrockMantleProvider } from "../capabilities/chat/providers/bedrock-mantle.js";
import { BedrockProvider } from "../capabilities/chat/providers/bedrock.js";
import { CertesiaProvider } from "../capabilities/chat/providers/certesia.js";
import { CloudflareAiGatewayProvider } from "../capabilities/chat/providers/cloudflare-ai-gateway.js";
import { CohereProvider } from "../capabilities/chat/providers/cohere.js";
import { CompatibleChatProvider } from "../capabilities/chat/providers/compatible.js";
import { ElevenLabsProvider } from "../capabilities/chat/providers/elevenlabs.js";
import { FalAIProvider } from "../capabilities/chat/providers/fal.js";
import { GithubCopilotProvider } from "../capabilities/chat/providers/githubcopilot.js";
import { GitLabDuoProvider } from "../capabilities/chat/providers/gitlab.js";
import { GoogleVertexProvider } from "../capabilities/chat/providers/google-vertex.js";
import { GoogleStudioProvider } from "../capabilities/chat/providers/googlestudio.js";
import { GreenPtProvider } from "../capabilities/chat/providers/greenpt.js";
import { HuggingFaceProvider } from "../capabilities/chat/providers/huggingface.js";
import { IdeogramProvider } from "../capabilities/chat/providers/ideogram.js";
import { InceptionProvider } from "../capabilities/chat/providers/inception.js";
import { KimiForCodingProvider } from "../capabilities/chat/providers/kimi-for-coding.js";
import { MistralProvider } from "../capabilities/chat/providers/mistral.js";
import { OpenAIProvider } from "../capabilities/chat/providers/openai.js";
import { PerplexityAgentProvider } from "../capabilities/chat/providers/perplexity-agent.js";
import { PollyProvider } from "../capabilities/chat/providers/polly.js";
import { ReplicateProvider } from "../capabilities/chat/providers/replicate.js";
import { SapAiCoreProvider } from "../capabilities/chat/providers/sap-ai-core.js";
import { ThinkingMachinesProvider } from "../capabilities/chat/providers/thinkingmachines.js";
import { WatsonxProvider } from "../capabilities/chat/providers/watsonx.js";
import { WorkersProvider } from "../capabilities/chat/providers/workers.js";
import type { AiProviderRegistration, AiProviderRegistry, ProviderRuntime } from "../runtime.js";

function compatibleChatProviders(runtime: ProviderRuntime): AiProviderRegistration<AIProvider>[] {
  return Object.entries(COMPATIBLE_CHAT_PROVIDERS).map(([name, definition]) => ({
    name,
    aliases: definition.aliases && [...definition.aliases],
    create: () => new CompatibleChatProvider(runtime, name, definition),
    metadata: {
      vendor: definition.vendor,
      categories: [...(definition.categories ?? ["chat"])],
      tags: definition.tags && [...definition.tags],
    },
  }));
}

export function chatProviders(runtime: ProviderRuntime): AiProviderRegistration<AIProvider>[] {
  return [
    ...compatibleChatProviders(runtime),
    {
      name: "anthropic",
      create: () => new AnthropicProvider(runtime),
      metadata: { vendor: "Anthropic", categories: ["chat"], tags: ["claude"] },
    },
    {
      name: "azure-openai",
      aliases: ["azure"],
      create: () => new AzureOpenAIProvider(runtime),
      metadata: { vendor: "Microsoft", categories: ["chat"], tags: ["azure"] },
    },
    {
      name: "bedrock",
      aliases: ["aws-bedrock"],
      create: () => new BedrockProvider(runtime),
      metadata: { vendor: "AWS", categories: ["chat"], tags: ["multi-provider"] },
    },
    {
      name: "bedrock-mantle",
      create: () => new BedrockMantleProvider(runtime),
      metadata: { vendor: "AWS", categories: ["chat"], tags: ["multi-provider"] },
    },
    {
      name: "cohere",
      create: () => new CohereProvider(runtime),
      metadata: { vendor: "Cohere", categories: ["chat"] },
    },
    {
      name: "github-copilot",
      create: () => new GithubCopilotProvider(runtime),
      metadata: { vendor: "GitHub", categories: ["chat"], tags: ["pairing"] },
    },
    {
      name: "google-ai-studio",
      aliases: ["google", "googleai"],
      create: () => new GoogleStudioProvider(runtime),
      metadata: { vendor: "Google", categories: ["chat"] },
    },
    {
      name: "huggingface",
      create: () => new HuggingFaceProvider(runtime),
      metadata: { vendor: "Hugging Face", categories: ["chat"] },
    },
    {
      name: "inception",
      create: () => new InceptionProvider(runtime),
      metadata: { vendor: "Modal Labs", categories: ["chat"] },
    },
    {
      name: "mistral",
      create: () => new MistralProvider(runtime),
      metadata: { vendor: "Mistral AI", categories: ["chat"] },
    },
    {
      name: "openai",
      aliases: ["gpt"],
      create: () => new OpenAIProvider(runtime),
      metadata: { vendor: "OpenAI", categories: ["chat"] },
    },
    {
      name: "perplexity-agent",
      create: () => new PerplexityAgentProvider(runtime),
      metadata: { vendor: "Perplexity", categories: ["chat"], tags: ["multi-provider"] },
    },
    {
      name: "replicate",
      create: () => new ReplicateProvider(runtime),
      metadata: { vendor: "Replicate", categories: ["chat"] },
    },
    {
      name: "cartesia",
      aliases: ["certesia"],
      create: () => new CertesiaProvider(runtime),
      metadata: { vendor: "Cartesia", categories: ["chat", "audio"] },
    },
    {
      name: "elevenlabs",
      create: () => new ElevenLabsProvider(runtime),
      metadata: { vendor: "ElevenLabs", categories: ["chat", "audio"] },
    },
    {
      name: "polly",
      create: () => new PollyProvider(runtime),
      metadata: { vendor: "AWS", categories: ["chat", "audio"] },
    },
    {
      name: "workers",
      aliases: ["workers-ai"],
      create: () => new WorkersProvider(runtime),
      metadata: { vendor: "Cloudflare", categories: ["chat"] },
    },
    {
      name: "fal",
      create: () => new FalAIProvider(runtime),
      metadata: { vendor: "Fal AI", categories: ["chat", "image", "video"] },
    },
    {
      name: "ideogram",
      create: () => new IdeogramProvider(runtime),
      metadata: { vendor: "Ideogram", categories: ["chat", "image"] },
    },
    {
      name: "google-vertex",
      aliases: ["vertex"],
      create: () => new GoogleVertexProvider(runtime),
      metadata: { vendor: "Google", categories: ["chat"] },
    },
    {
      name: "greenpt",
      create: () => new GreenPtProvider(runtime),
      metadata: { vendor: "GreenPT", categories: ["chat"] },
    },
    {
      name: "kimi-for-coding",
      aliases: ["kimi-coding"],
      create: () => new KimiForCodingProvider(runtime),
      metadata: { vendor: "Moonshot AI", categories: ["chat"], tags: ["coding"] },
    },
    {
      name: "thinkingmachines",
      aliases: ["tinker"],
      create: () => new ThinkingMachinesProvider(runtime),
      metadata: { vendor: "Thinking Machines", categories: ["chat"] },
    },
    {
      name: "gitlab",
      create: () => new GitLabDuoProvider(runtime),
      metadata: { vendor: "GitLab", categories: ["chat"], tags: ["multi-provider"] },
    },
    {
      name: "watsonx",
      create: () => new WatsonxProvider(runtime),
      metadata: { vendor: "IBM", categories: ["chat"] },
    },
    {
      name: "sap-ai-core",
      create: () => new SapAiCoreProvider(runtime),
      metadata: { vendor: "SAP", categories: ["chat"], tags: ["multi-provider"] },
    },
    {
      name: "cloudflare-ai-gateway",
      create: () => new CloudflareAiGatewayProvider(runtime),
      metadata: { vendor: "Cloudflare", categories: ["chat"], tags: ["multi-provider"] },
    },
  ];
}

export function registerChatProviders(
  registry: AiProviderRegistry,
  runtime: ProviderRuntime,
): void {
  for (const registration of chatProviders(runtime)) {
    registry.register("chat", registration);
  }
}
