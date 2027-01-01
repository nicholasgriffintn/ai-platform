import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { appendUrlPath } from "@ngriffin_uk/polychat-utility-server/urls";

import type { ProviderKeyStore } from "./api-keys.js";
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

const USER_GATEWAY_PROVIDER = "cloudflare-ai-gateway";
const GATEWAY_HEADER_PREFIX = "cf-aig-";
const GATEWAY_HOST = "gateway.ai.cloudflare.com";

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

  const raw = await keyStore.getProviderApiKey(userId, USER_GATEWAY_PROVIDER);

  if (!raw) {
    return null;
  }

  const record = parseStoredProviderConfiguration(raw);
  const accountId = record?.CLOUDFLARE_ACCOUNT_ID;
  const gatewayId = record?.CLOUDFLARE_GATEWAY_ID;
  const token = record?.CLOUDFLARE_API_TOKEN;

  if (!accountId || !gatewayId || !token) {
    return null;
  }

  return { accountId, gatewayId, token };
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
    const base = `https://gateway.ai.cloudflare.com/v1/${userGateway.accountId}/${userGateway.gatewayId}/${segment}`;

    return {
      mode: "user-gateway",
      url: appendUrlPath(base, path),
      headers: { ...headers, "cf-aig-authorization": `Bearer ${userGateway.token}` },
      gateway: true,
    };
  }

  if (env.AI_GATEWAY_TOKEN) {
    if (!env.AI) {
      throw new AssistantError(
        "AI binding is required for platform AI Gateway routing",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    const gateway = env.AI.gateway(resolveAiGatewayId());
    const base = await gateway.getUrl(segment);

    return {
      mode: "platform-gateway",
      url: appendUrlPath(base, path),
      headers: { ...headers, "cf-aig-authorization": env.AI_GATEWAY_TOKEN },
      gateway: true,
    };
  }

  if (!directBaseUrl) {
    throw new AssistantError(
      `No direct endpoint is configured for ${provider}. Configure an AI gateway in your profile, or set the platform AI gateway opt-in.`,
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
