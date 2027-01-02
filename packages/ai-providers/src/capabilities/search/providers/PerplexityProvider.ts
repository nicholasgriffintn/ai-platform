import { fetchProviderJson } from "../../../fetch.js";
import { resolveTransport } from "../../../transport.js";
import type { PerplexitySearchResult, SearchOptions, SearchResult } from "../../../types/index.js";
import { BaseSearchProvider } from "../base.js";

const CREDENTIAL_PROVIDER = "perplexity-ai";

export class PerplexityProvider extends BaseSearchProvider {
  protected async search(query: string, options: SearchOptions): Promise<SearchResult> {
    const apiKey = await this.resolveApiKey(CREDENTIAL_PROVIDER, "PERPLEXITY_API_KEY");
    const target = await resolveTransport({
      provider: CREDENTIAL_PROVIDER,
      endpoint: "search",
      headers: { Authorization: `Bearer ${apiKey}` },
      env: this.env,
      isOpenAiCompatible: false,
      directBaseUrl: "https://api.perplexity.ai",
      userId: this.user?.id,
      keyStore: this.runtime.host.keyStore(this.env),
    });
    const data = await fetchProviderJson<Omit<PerplexitySearchResult, "provider">>(
      "perplexity",
      target.url,
      {
        headers: target.headers,
        body: {
          query,
          max_results: options.max_results || 10,
          max_tokens_per_page: 1024,
          country: options.country || undefined,
          search_language_filter: options.language ? [options.language] : undefined,
        },
      },
    );

    return {
      provider: "perplexity",
      results: Array.isArray(data.results) ? data.results : [],
      id: data.id,
      server_time: data.server_time,
    };
  }
}
