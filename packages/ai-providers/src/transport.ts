import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { appendUrlPath } from "@ngriffin_uk/polychat-utility-server/urls";

import { hasUserProviderApiKey, type ProviderKeyStore } from "./api-keys.js";
import { hasConfigurationKeys } from "./credentials.js";
import type { ProviderEnv } from "./env.js";
import { resolveAiGatewayId } from "./gateway.js";
import { parseStoredProviderConfiguration } from "./utils/helpers.js";

export type TransportMode = "direct" | "user-gateway" | "platform-gateway";

export interface TransportInput {
  provider: string;
  endpoint: string;
  headers: Record<string, string>;
  env: ProviderEnv;
  isOpenAiCompatible: boolean;
  directBaseUrl?: string;
  userId?: number;
  keyStore?: ProviderKeyStore;
}

export interface RequestTarget {
  mode: TransportMode;
  url: string;
  headers: Record<string, string>;
  gateway: boolean;
}

export function directTarget(url: string, headers: Record<string, string>): RequestTarget {
  return { mode: "direct", url, headers, gateway: false };
}

export interface UserGatewayConfig {
  accountId: string;
  gatewayId: string;
  token: string;
}

export const USER_GATEWAY_PROVIDER = "cloudflare-ai-gateway";
export const USER_GATEWAY_KEYS = [
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_GATEWAY_ID",
  "CLOUDFLARE_API_TOKEN",
] as const;

const GATEWAY_HEADER_PREFIX = "cf-aig-";
const GATEWAY_HOST = "gateway.ai.cloudflare.com";
const GATEWAY_IDENTIFIER = /^[\w-]+$/;

export function gatewayUrl(accountId: string, gatewayId: string, segment: string): string {
  if (!GATEWAY_IDENTIFIER.test(accountId) || !GATEWAY_IDENTIFIER.test(gatewayId)) {
    throw new AssistantError(
      "The AI gateway account ID and gateway ID may only contain letters, numbers, hyphens and underscores",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return `https://${GATEWAY_HOST}/v1/${accountId}/${gatewayId}/${segment}`;
}

export async function resolvePlatformGateway(
  env: ProviderEnv,
  segment: string,
): Promise<{ url: string; authorization?: string } | null> {
  return env.AI
    ? {
        url: await env.AI.gateway(resolveAiGatewayId()).getUrl(segment),
        authorization: env.AI_GATEWAY_TOKEN || undefined,
      }
    : null;
}

function stripGatewayHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([key]) => !key.toLowerCase().startsWith(GATEWAY_HEADER_PREFIX)),
  );
}

function isGatewayUrl(url: string): boolean {
  try {
    return new URL(url).host === GATEWAY_HOST;
  } catch {
    return false;
  }
}

export async function resolveUserGateway(
  userId: number | undefined,
  keyStore: ProviderKeyStore | undefined,
): Promise<UserGatewayConfig | null> {
  if (!userId || !keyStore) {
    return null;
  }

  if (!(await hasUserProviderApiKey({ userId, keyStore, providerName: USER_GATEWAY_PROVIDER }))) {
    return null;
  }

  const raw = await keyStore.getProviderApiKey(userId, USER_GATEWAY_PROVIDER);

  if (!raw) {
    return null;
  }

  const record: object | null = parseStoredProviderConfiguration(raw);

  return hasConfigurationKeys(record, USER_GATEWAY_KEYS)
    ? {
        accountId: record.CLOUDFLARE_ACCOUNT_ID,
        gatewayId: record.CLOUDFLARE_GATEWAY_ID,
        token: record.CLOUDFLARE_API_TOKEN,
      }
    : null;
}

export async function resolveTransport(input: TransportInput): Promise<RequestTarget> {
  const { provider, endpoint, headers, env, isOpenAiCompatible, directBaseUrl, userId, keyStore } =
    input;

  if (endpoint.startsWith("http")) {
    return {
      mode: "direct",
      url: endpoint,
      headers: isGatewayUrl(endpoint) ? headers : stripGatewayHeaders(headers),
      gateway: false,
    };
  }

  const segment = isOpenAiCompatible ? "compat" : provider;
  const path = endpoint.replace(/^\/+/, "");

  const userGateway = await resolveUserGateway(userId, keyStore);

  if (userGateway) {
    const base = gatewayUrl(userGateway.accountId, userGateway.gatewayId, segment);

    return {
      mode: "user-gateway",
      url: appendUrlPath(base, path),
      headers: { ...headers, "cf-aig-authorization": `Bearer ${userGateway.token}` },
      gateway: true,
    };
  }

  const platformGateway = await resolvePlatformGateway(env, segment);

  if (platformGateway) {
    return {
      mode: "platform-gateway",
      url: appendUrlPath(platformGateway.url, path),
      headers: {
        ...headers,
        ...(platformGateway.authorization
          ? { "cf-aig-authorization": platformGateway.authorization }
          : {}),
      },
      gateway: true,
    };
  }

  if (!directBaseUrl) {
    throw new AssistantError(
      `No direct endpoint is configured for ${provider}. Configure an AI gateway in your profile, or configure the AI binding.`,
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return {
    mode: "direct",
    url: appendUrlPath(directBaseUrl, path),
    headers: stripGatewayHeaders(headers),
    gateway: false,
  };
}
