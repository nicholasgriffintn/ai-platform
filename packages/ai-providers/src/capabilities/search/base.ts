import { resolveHostProviderApiKey } from "../../credentials.js";
import type { ProviderEnv, ProviderUser } from "../../env.js";
import { isProviderError } from "../../errors.js";
import type { ProviderRuntime } from "../../runtime.js";
import type { SearchOptions, SearchProvider, SearchResult } from "../../types/index.js";
import { formatProviderError } from "../../utils/errors.js";

export abstract class BaseSearchProvider implements SearchProvider {
  constructor(
    protected readonly env: ProviderEnv,
    protected readonly user: ProviderUser | undefined,
    protected readonly runtime: ProviderRuntime,
  ) {}

  protected abstract search(query: string, options: SearchOptions): Promise<SearchResult>;

  async performWebSearch(query: string, options: SearchOptions = {}): Promise<SearchResult> {
    try {
      return await this.search(query, options);
    } catch (error) {
      if (isProviderError(error)) {
        throw error;
      }

      return {
        status: "error",
        error: await formatProviderError(error, "Error performing web search"),
      };
    }
  }

  protected resolveApiKey(providerName: string, envKeyName: string): Promise<string> {
    return resolveHostProviderApiKey(this.runtime.host, {
      env: this.env,
      providerName,
      envKeyName,
      userId: this.user?.id,
    });
  }
}
