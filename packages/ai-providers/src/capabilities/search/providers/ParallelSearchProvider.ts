import { fetchProviderJson } from "../../../fetch.js";
import { getAiGatewayMetadataHeaders, resolveAiGatewayCacheTtl } from "../../../gateway.js";
import { resolveTransport } from "../../../transport.js";
import type { ParallelSearchResult, SearchOptions, SearchResult } from "../../../types/index.js";
import { BaseSearchProvider } from "../base.js";

export class ParallelSearchProvider extends BaseSearchProvider {
  protected async search(query: string, options: SearchOptions): Promise<SearchResult> {
    const target = await resolveTransport({
      provider: "parallel",
      endpoint: "v1beta/search",
      headers: {
        "x-api-key": await this.resolveApiKey("parallel", "PARALLEL_API_KEY"),
        "cf-aig-metadata": JSON.stringify({
          ...getAiGatewayMetadataHeaders({ user: this.user }),
          provider: "parallel",
        }),
        "cf-aig-cache-ttl": resolveAiGatewayCacheTtl().toString(),
      },
      env: this.env,
      isOpenAiCompatible: false,
      directBaseUrl: "https://api.parallel.ai",
      userId: this.user?.id,
      keyStore: this.runtime.host.keyStore(this.env),
    });
    const queries = options.parallel_search_queries;
    const data = await fetchProviderJson<ParallelSearchResult>("parallel", target.url, {
      headers: target.headers,
      body: {
        objective: options.system_prompt || query,
        search_queries: queries?.length ? queries : [query],
        processor: options.parallel_processor || "base",
        max_results: options.max_results ?? 10,
        max_chars_per_result: options.parallel_max_chars_per_result ?? 6000,
      },
    });

    return { ...data, provider: "parallel" };
  }
}
