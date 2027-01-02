import { fetchProviderJson } from "../../../fetch.js";
import type { SearchOptions, SearchResult, TavilySearchResult } from "../../../types/index.js";
import { BaseSearchProvider } from "../base.js";

export class TavilyProvider extends BaseSearchProvider {
  protected async search(query: string, options: SearchOptions): Promise<SearchResult> {
    const data = await fetchProviderJson<TavilySearchResult>(
      "tavily",
      "https://api.tavily.com/search",
      {
        apiKey: await this.resolveApiKey("tavily", "TAVILY_API_KEY"),
        body: {
          query,
          search_depth: options.search_depth || "basic",
          include_answer: options.include_answer || false,
          include_raw_content: options.include_raw_content || false,
          include_images: options.include_images || false,
          max_results: options.max_results || 9,
          topic: options.topic || undefined,
          days: options.topic === "news" ? options.days || undefined : undefined,
        },
      },
    );

    return { ...data, provider: "tavily" };
  }
}
