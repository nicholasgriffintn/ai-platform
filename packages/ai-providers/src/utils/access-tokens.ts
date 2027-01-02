import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { formatProviderError } from "./errors.js";

const DEFAULT_REFRESH_MARGIN_MS = 60_000;
const DEFAULT_TOKEN_LIFETIME_SECONDS = 3600;

export interface AccessToken {
  token: string;
  expiresAt?: number;
}

export function createAccessTokenCache<TToken extends AccessToken>(
  refreshMarginMs = DEFAULT_REFRESH_MARGIN_MS,
): (key: string, requestToken: () => Promise<TToken>) => Promise<TToken> {
  const tokens = new Map<string, TToken>();

  return async (key, requestToken) => {
    const cached = tokens.get(key);

    if (
      cached &&
      (cached.expiresAt === undefined || cached.expiresAt - refreshMarginMs > Date.now())
    ) {
      return cached;
    }

    const token = await requestToken();

    tokens.set(key, token);

    return token;
  };
}

export async function requestOAuthToken(
  url: string,
  form: Record<string, string>,
  provider: string,
): Promise<AccessToken> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams(form).toString(),
  });

  if (!response.ok) {
    throw new AssistantError(
      await formatProviderError(response, `Failed to get an access token for ${provider}`),
      ErrorType.PROVIDER_ERROR,
      response.status,
    );
  }

  const data: unknown = await response.json();

  if (!isRecord(data) || typeof data.access_token !== "string" || !data.access_token) {
    throw new AssistantError(
      `The ${provider} token response did not include an access token`,
      ErrorType.PROVIDER_ERROR,
      502,
    );
  }

  const lifetimeSeconds =
    typeof data.expires_in === "number" && data.expires_in > 0
      ? data.expires_in
      : DEFAULT_TOKEN_LIFETIME_SECONDS;

  return { token: data.access_token, expiresAt: Date.now() + lifetimeSeconds * 1000 };
}
