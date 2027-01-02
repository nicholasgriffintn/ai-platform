import {
  CloudflareWebSearchProvider,
  CloudflareAiSearchProvider,
  DuckDuckGoProvider,
  ExaSearchProvider,
  GreenPtSearchProvider,
  ParallelSearchProvider,
  PerplexityProvider,
  SerperProvider,
  TavilyProvider,
} from "../capabilities/search/providers/index.js";
import type { ProviderEnv, ProviderUser } from "../env.js";
import type {
  AiProviderRegistration,
  AiProviderRegistry,
  ProviderFactoryContext,
  ProviderRuntime,
} from "../runtime.js";
import type { SearchProvider } from "../types/index.js";
import { ensureEnv, ensureUser } from "./utils.js";

type SearchProviderClass = new (
  env: ProviderEnv,
  user: ProviderUser | undefined,
  runtime: ProviderRuntime,
) => SearchProvider;

function searchProviders(runtime: ProviderRuntime): AiProviderRegistration<SearchProvider>[] {
  const fromContext = (Provider: SearchProviderClass) => (context: ProviderFactoryContext) =>
    new Provider(ensureEnv(context), ensureUser(context, { optional: true }), runtime);

  return [
    {
      name: "cloudflare",
      lifecycle: "transient",
      create: fromContext(CloudflareWebSearchProvider),
      metadata: { vendor: "Cloudflare", categories: ["search"], tags: ["websearch", "ai-gateway"] },
    },
    {
      name: "cloudflare-ai-search",
      lifecycle: "transient",
      create: fromContext(CloudflareAiSearchProvider),
      metadata: { vendor: "Cloudflare", categories: ["search"], tags: ["retrieval", "knowledge"] },
    },
    {
      name: "serper",
      lifecycle: "transient",
      create: fromContext(SerperProvider),
      metadata: { vendor: "Serper", categories: ["search"] },
    },
    {
      name: "tavily",
      lifecycle: "transient",
      create: fromContext(TavilyProvider),
      metadata: { vendor: "Tavily", categories: ["search"], tags: ["research"] },
    },
    {
      name: "perplexity",
      lifecycle: "transient",
      create: fromContext(PerplexityProvider),
      metadata: { vendor: "Perplexity", categories: ["search", "chat"] },
    },
    {
      name: "parallel",
      lifecycle: "transient",
      create: fromContext(ParallelSearchProvider),
      metadata: { vendor: "Parallel", categories: ["search", "research"] },
    },
    {
      name: "duckduckgo",
      lifecycle: "transient",
      create: fromContext(DuckDuckGoProvider),
      metadata: { vendor: "DuckDuckGo", categories: ["search"] },
    },
    {
      name: "exa",
      lifecycle: "transient",
      create: fromContext(ExaSearchProvider),
      metadata: { vendor: "Exa", categories: ["search", "research"] },
    },
    {
      name: "greenpt",
      lifecycle: "transient",
      create: fromContext(GreenPtSearchProvider),
      metadata: { vendor: "GreenPT", categories: ["search"], tags: ["websearch"] },
    },
  ];
}

export function registerSearchProviders(
  registry: AiProviderRegistry,
  runtime: ProviderRuntime,
): void {
  for (const registration of searchProviders(runtime)) {
    registry.register("search", registration);
  }
}
