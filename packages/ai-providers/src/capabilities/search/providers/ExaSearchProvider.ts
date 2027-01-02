import { fetchProviderJson } from "../../../fetch.js";
import type {
  ExaAnswerResult,
  ExaSearchResult,
  SearchOptions,
  SearchResult,
} from "../../../types/index.js";
import { BaseSearchProvider } from "../base.js";

const EXA_API = "https://api.exa.ai";

export class ExaSearchProvider extends BaseSearchProvider {
  protected async search(query: string, options: SearchOptions): Promise<SearchResult> {
    const headers = { "x-api-key": await this.resolveApiKey("exa", "EXA_API_KEY") };
    const text = options.include_raw_content ?? false;

    if (options.include_answer) {
      const answer = await fetchProviderJson<ExaAnswerResult>("exa", `${EXA_API}/answer`, {
        headers,
        body: {
          query,
          userLocation: options.country,
          text,
          systemPrompt: options.system_prompt || "",
        },
      });

      return { ...answer, provider: "exa", results: answer.citations || [] };
    }

    const { results } = await fetchProviderJson<ExaSearchResult>("exa", `${EXA_API}/search`, {
      headers,
      body: {
        query,
        type: "auto",
        userLocation: options.country,
        numResults: options.max_results || 5,
        contents: { text },
      },
    });

    return { provider: "exa", results: results || [] };
  }
}
