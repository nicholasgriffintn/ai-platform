import { fetchProviderJson } from "../../../fetch.js";
import type { SearchOptions, SearchResult, SerperSearchResult } from "../../../types/index.js";
import { BaseSearchProvider } from "../base.js";

export class SerperProvider extends BaseSearchProvider {
  protected async search(query: string, options: SearchOptions): Promise<SearchResult> {
    const news = options.topic === "news";
    const data = await fetchProviderJson<
      SerperSearchResult & { news?: SerperSearchResult["organic"] }
    >("serper", `https://google.serper.dev/${news ? "news" : "search"}`, {
      headers: { "X-API-KEY": await this.resolveApiKey("serper", "SERPER_API_KEY") },
      body: {
        q: query,
        gl: options.country || "gb",
        location: options.location,
        hl: options.language || "en",
        tbs: options.timePeriod ?? (news && options.days ? `qdr:d${options.days}` : undefined),
        autocorrect: options.autocorrect ?? true,
        num: options.num || 10,
        page: options.page || 1,
      },
    });

    return { ...data, organic: data.news ?? data.organic, provider: "serper" };
  }
}
