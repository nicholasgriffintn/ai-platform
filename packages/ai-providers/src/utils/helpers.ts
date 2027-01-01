import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { redactSensitiveTokens } from "@ngriffin_uk/polychat-utility-server/redaction";

import { getAiGatewayMetadataHeaders, getAiGatewayCacheHeaders } from "../gateway.js";
import { isProviderPayload } from "../types/index.js";
import type { ProviderResponse, ChatCompletionParameters } from "../types/index.js";

export function validateAiGatewayToken(params: ChatCompletionParameters): void {
  if (!params.env.AI_GATEWAY_TOKEN) {
    throw new AssistantError("Missing AI_GATEWAY_TOKEN", ErrorType.CONFIGURATION_ERROR);
  }
}

export function buildAiGatewayHeaders(
  params: ChatCompletionParameters,
  apiKey: string,
): Record<string, string> {
  return {
    "cf-aig-authorization": params.env.AI_GATEWAY_TOKEN || "",
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "cf-aig-metadata": JSON.stringify(getAiGatewayMetadataHeaders(params)),
    ...getAiGatewayCacheHeaders(params),
  };
}

export function buildMetricsSettings(params: ChatCompletionParameters): Record<string, any> {
  return {
    temperature: params.temperature,
    max_tokens: params.max_tokens,
    top_p: params.top_p,
    top_k: params.top_k,
    seed: params.seed,
    repetition_penalty: params.repetition_penalty,
    frequency_penalty: params.frequency_penalty,
    presence_penalty: params.presence_penalty,
  };
}

export function parseDelimitedCredentials(
  credentialString: string,
  delimiter = "::@@::",
  expectedParts: number,
  errorMessage = "Invalid credentials format",
): string[] {
  const parts = credentialString.split(delimiter);

  if (parts.length !== expectedParts) {
    throw new AssistantError(errorMessage, ErrorType.CONFIGURATION_ERROR);
  }

  return parts;
}

export function parseAwsCredentials(credentialString: string): {
  accessKey: string;
  secretKey: string;
} {
  const [accessKey, secretKey] = parseDelimitedCredentials(
    credentialString,
    "::@@::",
    2,
    "Invalid AWS credentials format",
  ).map((part) => part.trim());

  if (!accessKey || !secretKey) {
    throw new AssistantError("Invalid AWS credentials format", ErrorType.CONFIGURATION_ERROR);
  }

  return { accessKey, secretKey };
}

const STORED_PROVIDER_CONFIGURATION_MARKER = "polychat_provider_configuration";

export function serializeStoredProviderConfiguration(values: Record<string, string>): string {
  return JSON.stringify({ [STORED_PROVIDER_CONFIGURATION_MARKER]: 1, values });
}

export function parseStoredProviderConfiguration(raw: string): Record<string, string> | null {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || parsed[STORED_PROVIDER_CONFIGURATION_MARKER] !== 1) {
    return null;
  }

  const values = parsed.values;

  if (!isRecord(values)) {
    return null;
  }

  return Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

export function requireStoredConfigurationValue(
  configuration: Record<string, string>,
  key: string,
  provider: string,
): string {
  const value = configuration[key];

  if (typeof value !== "string" || !value.trim()) {
    throw new AssistantError(
      `Missing ${key} in the stored configuration for ${provider}`,
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return value;
}

export async function safeParseJSON<T = any>(response: Response, context: string): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch (jsonError) {
    const responseText = await response.text().catch(() => "[unable to read]");
    const redactedResponseText = redactSensitiveTokens(responseText);

    throw new AssistantError(
      `${context} returned invalid JSON response: ${jsonError instanceof Error ? jsonError.message : "Unknown JSON parse error"}`,
      ErrorType.PROVIDER_ERROR,
      500,
      {
        responsePreview: redactedResponseText.substring(0, 200),
        originalError: jsonError,
      },
    );
  }
}

type AssetReference = {
  key?: string;
  url?: string;
};

const GENERATED_CONTENT_URL_KEYS = ["image_url", "video_url", "audio_url"] as const;

function findGeneratedContentUrl(content: unknown): string | undefined {
  if (!Array.isArray(content)) {
    return undefined;
  }

  for (const part of content) {
    if (!isRecord(part)) {
      continue;
    }

    for (const key of GENERATED_CONTENT_URL_KEYS) {
      const value = part[key];
      const url = isRecord(value) ? value.url : undefined;

      if (typeof url === "string" && url) {
        return url;
      }
    }
  }

  return undefined;
}

export function extractGeneratedAsset(response: ProviderResponse): AssetReference {
  if (!isProviderPayload(response)) {
    return {};
  }

  const attachments =
    (isRecord(response.data) ? response.data.attachments : undefined) ?? response.attachments;

  if (Array.isArray(attachments) && attachments.length > 0) {
    const [first] = attachments;

    if (first && typeof first === "object") {
      const asset = first as AssetReference;

      return {
        url: asset.url,
        key: asset.key,
      };
    }
  }

  const contentUrl = findGeneratedContentUrl(response.response);

  if (contentUrl) {
    return { url: contentUrl };
  }

  if (typeof response.url === "string") {
    return { url: response.url };
  }

  if (typeof response.output === "string") {
    return { url: response.output };
  }

  if (Array.isArray(response.output) && response.output.length > 0) {
    const [first] = response.output;

    if (typeof first === "string") {
      return { url: first };
    }

    if (first && typeof first === "object") {
      const asset = first as AssetReference;

      if (asset.url) {
        return {
          url: asset.url,
          key: asset.key,
        };
      }
    }
  }

  return {};
}
