import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRuntime } from "../../../../__test__/test-runtime.js";
import type { ProviderKeyStore } from "../../../../api-keys.js";
import type { ProviderEnv } from "../../../../env.js";
import { createCatalogueModelResolver } from "../../../../model-resolver.js";
import type { ChatCompletionParameters } from "../../../../types/index.js";
import { serializeStoredProviderConfiguration } from "../../../../utils/helpers.js";
import { CloudflareAiGatewayProvider } from "../cloudflare-ai-gateway.js";

const modelConfig: ModelConfigItem = {
  matchingModel: "moonshotai/kimi-k3",
  provider: "cloudflare-ai-gateway",
};

function createRuntime(keyStore?: ProviderKeyStore) {
  return createTestRuntime({
    models: {
      ...createCatalogueModelResolver(),
      getModelConfigByMatchingModel: async () => modelConfig,
    },
    ...(keyStore ? { keyStore: () => keyStore } : {}),
  });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function createParams(
  env: ProviderEnv,
  overrides: Partial<ChatCompletionParameters> = {},
): ChatCompletionParameters {
  return {
    model: "moonshotai/kimi-k3",
    messages: [{ role: "user", content: "Hello" }],
    env,
    ...overrides,
  };
}

function mockChatCompletion(): void {
  fetchMock.mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          id: "chatcmpl-test",
          object: "chat.completion",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Hello from the gateway" },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
  );
}

function userKeyStore(record: Record<string, string>): ProviderKeyStore {
  return {
    hasProviderApiKey: vi.fn(async () => true),
    getProviderApiKey: vi.fn(async () => serializeStoredProviderConfiguration(record)),
  };
}

const userContext = { context: { user: { id: 42 } } } as Partial<ChatCompletionParameters>;

describe("CloudflareAiGatewayProvider", () => {
  it("rejects with a configuration error when nothing is configured", async () => {
    const provider = new CloudflareAiGatewayProvider(createRuntime());

    await expect(provider.getResponse(createParams({}))).rejects.toMatchObject({
      type: ErrorType.CONFIGURATION_ERROR,
      message: expect.stringContaining("not configured"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts to the gateway universal endpoint with the cf-aig-authorization header", async () => {
    mockChatCompletion();
    const provider = new CloudflareAiGatewayProvider(createRuntime());
    const params = createParams({
      CLOUDFLARE_API_TOKEN: "gateway-token",
      CLOUDFLARE_ACCOUNT_ID: "acct-123",
      CLOUDFLARE_GATEWAY_ID: "gw-456",
    });

    const result = await provider.getResponse(params);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [input, init] = fetchMock.mock.calls[0] ?? [];

    expect(String(input)).toBe(
      "https://gateway.ai.cloudflare.com/v1/acct-123/gw-456/compat/chat/completions",
    );

    const headers = (init as RequestInit).headers as Record<string, string>;

    expect(headers["cf-aig-authorization"]).toBe("Bearer gateway-token");
    expect(headers.Authorization).toBeUndefined();
    expect(headers["Content-Type"]).toBe("application/json");

    const body = JSON.parse(String((init as RequestInit).body));

    expect(body.model).toBe("moonshotai/kimi-k3");
    expect(result).toMatchObject({ response: "Hello from the gateway" });
  });

  it("reads connection details from the user's stored configuration record", async () => {
    mockChatCompletion();
    const keyStore = userKeyStore({
      CLOUDFLARE_API_TOKEN: "gateway-token",
      CLOUDFLARE_ACCOUNT_ID: "acct-123",
      CLOUDFLARE_GATEWAY_ID: "gw-456",
    });
    const provider = new CloudflareAiGatewayProvider(createRuntime(keyStore));

    const result = await provider.getResponse(createParams({}, userContext));

    const [input, init] = fetchMock.mock.calls[0] ?? [];

    expect(String(input)).toBe(
      "https://gateway.ai.cloudflare.com/v1/acct-123/gw-456/compat/chat/completions",
    );
    expect((init as RequestInit).headers as Record<string, string>).toMatchObject({
      "cf-aig-authorization": "Bearer gateway-token",
    });
    expect(result).toMatchObject({ response: "Hello from the gateway" });
  });

  it("prefers the user's stored configuration over platform env", async () => {
    mockChatCompletion();
    const keyStore = userKeyStore({
      CLOUDFLARE_API_TOKEN: "record-token",
      CLOUDFLARE_ACCOUNT_ID: "record-acct",
      CLOUDFLARE_GATEWAY_ID: "record-gw",
    });
    const provider = new CloudflareAiGatewayProvider(createRuntime(keyStore));
    const params = createParams(
      {
        CLOUDFLARE_API_TOKEN: "env-token",
        CLOUDFLARE_ACCOUNT_ID: "env-acct",
        CLOUDFLARE_GATEWAY_ID: "env-gw",
      },
      userContext,
    );

    await provider.getResponse(params);

    const [input, init] = fetchMock.mock.calls[0] ?? [];

    expect(String(input)).toBe(
      "https://gateway.ai.cloudflare.com/v1/record-acct/record-gw/compat/chat/completions",
    );
    expect((init as RequestInit).headers as Record<string, string>).toMatchObject({
      "cf-aig-authorization": "Bearer record-token",
    });
  });

  it("routes through the AI binding when no gateway configuration exists", async () => {
    mockChatCompletion();
    const getUrl = vi.fn(
      async () => "https://gateway.ai.cloudflare.com/v1/acct/llm-assistant/compat",
    );
    const env = {
      AI: { gateway: vi.fn(() => ({ getUrl })) },
      AI_GATEWAY_TOKEN: "platform-token",
    } as unknown as ProviderEnv;
    const provider = new CloudflareAiGatewayProvider(createRuntime());

    const result = await provider.getResponse(createParams(env));

    expect(getUrl).toHaveBeenCalledWith("compat");

    const [input, init] = fetchMock.mock.calls[0] ?? [];

    expect(String(input)).toBe(
      "https://gateway.ai.cloudflare.com/v1/acct/llm-assistant/compat/chat/completions",
    );
    expect((init as RequestInit).headers as Record<string, string>).toMatchObject({
      "cf-aig-authorization": "platform-token",
    });
    expect(result).toMatchObject({ response: "Hello from the gateway" });
  });
});
