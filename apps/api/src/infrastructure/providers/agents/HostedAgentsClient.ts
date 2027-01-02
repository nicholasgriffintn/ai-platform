import {
  openAIArtifactListSchema,
  type BedrockManagedAgentRegion,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { readResponseTextWithinLimit } from "@ngriffin_uk/polychat-utility-server/http";
import {
  buildProviderResponseErrorDetails,
  getProviderResponseErrorMessage,
} from "@ngriffin_uk/polychat-utility-server/provider-errors";
import { withRetry } from "@ngriffin_uk/polychat-utility-server/retries";
import { AwsClient } from "aws4fetch";

const REQUEST_TIMEOUT_MS = 30_000;
const SESSION_DELETE_MAX_ATTEMPTS = 4;
const MAX_ERROR_BYTES = 64 * 1024;
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_RESULT_BYTES = 2 * 1024 * 1024;
const MAX_DIFF_BYTES = 32 * 1024 * 1024;

export interface HostedAgentsEndpoint {
  provider: string;
  sessionsUrl: string;
  fetch(url: string, init: RequestInit & { headers: Record<string, string> }): Promise<Response>;
}

export interface AwsSessionCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

interface HostedAgentsRequest {
  method?: "GET" | "POST" | "DELETE";
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  streaming?: boolean;
}

export function openAIAgentsEndpoint(apiKey: string): HostedAgentsEndpoint {
  return {
    provider: "openai",
    sessionsUrl: "https://api.openai.com/v1/agents/sessions",
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        headers: {
          ...init.headers,
          Authorization: `Bearer ${apiKey}`,
          "OpenAI-Beta": "agents=v1",
        },
      }),
  };
}

export function bedrockManagedAgentsEndpoint(
  region: BedrockManagedAgentRegion,
  credentials: AwsSessionCredentials,
): HostedAgentsEndpoint {
  const signer = new AwsClient({
    ...credentials,
    service: "bedrock-mantle",
    region,
    retries: 0,
  });

  return {
    provider: "bedrock-mantle",
    sessionsUrl: `https://bedrock-mantle.${region}.api.aws/openai/v1/agents/sessions`,
    fetch: (url, init) => signer.fetch(url, init),
  };
}

export class HostedAgentsClient {
  constructor(private readonly endpoint: HostedAgentsEndpoint) {}

  async createSession(body: Record<string, unknown>): Promise<ReadableStream<Uint8Array>> {
    const response = await this.request("", {
      method: "POST",
      body,
      headers: { Accept: "text/event-stream" },
      streaming: true,
    });

    if (!response.body) {
      throw new AssistantError(
        `${this.endpoint.provider} agents returned an empty response`,
        ErrorType.EXTERNAL_API_ERROR,
        502,
      );
    }

    return response.body;
  }

  createManagedSession(body: Record<string, unknown>): Promise<unknown> {
    return this.json("", { method: "POST", body });
  }

  retrieveSession(sessionId: string): Promise<unknown> {
    return this.json(`/${encodeURIComponent(sessionId)}`);
  }

  listSessions(after?: string): Promise<unknown> {
    return this.json(`?${pageQuery("desc", after)}`);
  }

  listSessionTurns(sessionId: string): Promise<unknown> {
    return this.json(`/${encodeURIComponent(sessionId)}/turns?${pageQuery("desc")}`);
  }

  listSessionItems(sessionId: string, after?: string): Promise<unknown> {
    return this.json(`/${encodeURIComponent(sessionId)}/items?${pageQuery("asc", after)}`);
  }

  async submitSessionEvents(
    sessionId: string,
    events: Record<string, unknown>[],
    idempotencyKey?: string,
  ): Promise<void> {
    const response = await this.request(`/${encodeURIComponent(sessionId)}/events`, {
      method: "POST",
      body: { events },
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
    });

    await response.body?.cancel();
  }

  async downloadArtifacts(params: {
    sessionId: string;
    turnId: string;
  }): Promise<{ result?: string; diff?: string }> {
    const path = `/${encodeURIComponent(params.sessionId)}/artifacts`;
    const artifacts = openAIArtifactListSchema
      .parse(await this.json(`${path}?${pageQuery("desc")}`))
      .data.filter((artifact) => artifact.turn_id === params.turnId);
    const download = async (name: string, maxBytes: number) => {
      const artifact = artifacts.find((item) => item.path === `/workspace/outputs/${name}`);

      return artifact
        ? readResponseTextWithinLimit(
            await this.request(`${path}/${encodeURIComponent(artifact.id)}/content`, {
              streaming: true,
            }),
            maxBytes,
          )
        : undefined;
    };

    const [result, diff] = await Promise.all([
      download("result.json", MAX_RESULT_BYTES),
      download("diff.patch", MAX_DIFF_BYTES),
    ]);

    return { result, diff };
  }

  async deleteSession(sessionId: string): Promise<void> {
    await withRetry(
      async () => {
        const response = await this.request(`/${encodeURIComponent(sessionId)}`, {
          method: "DELETE",
        });

        await response.body?.cancel();
      },
      {
        maxAttempts: SESSION_DELETE_MAX_ATTEMPTS,
        baseDelayMs: 250,
        isRetryableError: (error) => hasStatus(error, 409),
      },
    ).catch((error: unknown) => {
      if (!hasStatus(error, 404)) {
        throw error;
      }
    });
  }

  private async json(path: string, options?: HostedAgentsRequest): Promise<unknown> {
    const response = await this.request(path, options);

    return JSON.parse(await readResponseTextWithinLimit(response, MAX_JSON_BYTES));
  }

  private async request(
    path: string,
    { method = "GET", body, headers = {}, streaming = false }: HostedAgentsRequest = {},
  ): Promise<Response> {
    const { provider, sessionsUrl } = this.endpoint;
    const response = await this.endpoint.fetch(`${sessionsUrl}${path}`, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "manual",
      ...(streaming ? {} : { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
    });

    if (response.ok) {
      return response;
    }

    const details = buildProviderResponseErrorDetails({
      provider,
      endpoint: "Agents API",
      status: response.status,
      responseText: await readResponseTextWithinLimit(response, MAX_ERROR_BYTES),
    });

    throw new AssistantError(
      getProviderResponseErrorMessage(details),
      ErrorType.EXTERNAL_API_ERROR,
      response.status === 404 || response.status === 409 ? response.status : 502,
      { requestId: response.headers.get("x-amzn-requestid") ?? undefined },
    );
  }
}

function pageQuery(order: "asc" | "desc", after?: string): URLSearchParams {
  return new URLSearchParams({ limit: "100", order, ...(after ? { after } : {}) });
}

function hasStatus(error: unknown, status: number): boolean {
  return error instanceof AssistantError && error.statusCode === status;
}
