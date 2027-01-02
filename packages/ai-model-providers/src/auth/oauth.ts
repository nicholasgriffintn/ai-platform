import { isRecord } from "@ngriffin_uk/polychat-utility-core";

import { misconfigured, modelProviderErrorFromStatus } from "../errors.js";
import { type Fetcher, readUpstreamError } from "../http.js";

const DEFAULT_LIFETIME_SECONDS = 3600;
const EXPIRY_MARGIN_SECONDS = 60;

export interface TokenRequest {
  url: string;
  context: string;
  parameters: Record<string, string>;
}

export class OAuthTokenSource {
  private readonly cached = new Map<string, { token: string; expiresAt: number }>();

  constructor(
    private readonly fetcher: Fetcher,
    private readonly describe: (scope: string) => TokenRequest | Promise<TokenRequest>,
    private readonly defaultScope: string,
  ) {}

  async token(scope = this.defaultScope): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const cached = this.cached.get(scope);

    if (cached && cached.expiresAt - EXPIRY_MARGIN_SECONDS > now) {
      return cached.token;
    }

    const { url, context, parameters } = await this.describe(scope);
    const response = await this.fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(parameters),
    });

    if (!response.ok) {
      throw modelProviderErrorFromStatus(
        response.status,
        context,
        await readUpstreamError(response),
      );
    }

    const body: unknown = await response.json();

    if (!isRecord(body) || typeof body.access_token !== "string") {
      throw misconfigured(`${context} returned no access token`);
    }

    this.cached.set(scope, {
      token: body.access_token,
      expiresAt:
        now + (typeof body.expires_in === "number" ? body.expires_in : DEFAULT_LIFETIME_SECONDS),
    });

    return body.access_token;
  }
}
