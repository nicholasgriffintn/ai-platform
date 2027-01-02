import { randomHex, randomUUIDLike } from "@ngriffin_uk/polychat-utility-core";

import { fetchProviderJson } from "../../../fetch.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { createAccessTokenCache } from "../../../utils/access-tokens.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const copilotToken = createAccessTokenCache();

export class GithubCopilotProvider extends BaseProvider {
  name = "github-copilot";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  private readonly userAgent = "GitHubCopilotChat/0.8.0";
  private readonly editorPluginVersion = "copilot-chat/0.8.0";
  private readonly editorVersion = "vscode/1.83.1";
  private machineId?: string;
  private sessionId?: string;

  protected getProviderKeyName(): string {
    return "GITHUB_COPILOT_TOKEN";
  }

  protected validateParams(params: ChatCompletionParameters): void {
    void super.validateParams(params);
  }

  protected async getEndpoint(): Promise<string> {
    return "https://api.githubcopilot.com/chat/completions";
  }

  private async getCopilotBearer(params: ChatCompletionParameters): Promise<string> {
    const hostToken = await this.getApiKey(params, params.context?.user?.id);
    const { token } = await copilotToken(hostToken, async () => {
      const data = await fetchProviderJson<{ token: string; expires_at?: number }>(
        this.name,
        "https://api.github.com/copilot_internal/v2/token",
        { method: "GET", headers: { Authorization: `token ${hostToken}` } },
      );

      return {
        token: data.token,
        expiresAt: data.expires_at === undefined ? undefined : data.expires_at * 1000,
      };
    });

    return token;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const bearer = await this.getCopilotBearer(params);

    if (!this.machineId) {
      this.machineId = randomHex(64);
    }

    if (!this.sessionId) {
      this.sessionId = [8, 4, 4, 4, 25].map((n) => randomHex(n)).join("-");
    }

    return {
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json; charset=utf-8",
      "User-Agent": this.userAgent,
      Accept: "*/*",
      "Accept-Encoding": "gzip,deflate,br",
      "Openai-Intent": "conversation-panel",
      "Openai-Organization": "github-copilot",
      "Editor-Plugin-Version": this.editorPluginVersion,
      "Editor-Version": this.editorVersion,
      "Vscode-Machineid": this.machineId,
      "Vscode-Sessionid": this.sessionId,
      "X-Request-Id": randomUUIDLike(),
    };
  }
}
