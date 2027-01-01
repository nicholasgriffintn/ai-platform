import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRuntime } from "../../../../__test__/test-runtime.js";
import type { ProviderEnv } from "../../../../env.js";
import { createCatalogueModelResolver } from "../../../../model-resolver.js";
import type { ChatCompletionParameters } from "../../../../types/index.js";
import { serializeStoredProviderConfiguration } from "../../../../utils/helpers.js";
import type { CompatibleChatProviderDefinition } from "../../compatible-providers.js";
import { CompatibleChatProvider } from "../compatible.js";

const definition: CompatibleChatProviderDefinition = {
  vendor: "Test",
  apiKey: "TEST_GATEWAY_TOKEN",
  endpoint: { url: "https://${TEST_GATEWAY_HOST}/v1" },
};

const modelConfig: ModelConfigItem = {
  matchingModel: "test-model",
  provider: "test-gateway",
};

const runtime = createTestRuntime({
  models: {
    ...createCatalogueModelResolver(),
    getModelConfigByMatchingModel: async () => modelConfig,
  },
});

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function createParams(env: ProviderEnv): ChatCompletionParameters {
  return {
    model: "test-model",
    messages: [{ role: "user", content: "Hello" }],
    env,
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
              message: { role: "assistant", content: "Hello" },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
  );
}

describe("CompatibleChatProvider stored configuration", () => {
  it("interpolates the endpoint and bearer token from platform env", async () => {
    mockChatCompletion();
    const provider = new CompatibleChatProvider(runtime, "test-gateway", definition);
    const params = createParams({
      TEST_GATEWAY_TOKEN: "token-123",
      TEST_GATEWAY_HOST: "example.test",
    });

    await provider.getResponse(params);

    const [input, init] = fetchMock.mock.calls[0] ?? [];

    expect(String(input)).toBe("https://example.test/v1/chat/completions");
    expect((init as RequestInit).headers as Record<string, string>).toMatchObject({
      Authorization: "Bearer token-123",
    });
  });

  it("interpolates the endpoint and bearer token from a stored configuration record", async () => {
    mockChatCompletion();
    const provider = new CompatibleChatProvider(runtime, "test-gateway", definition);
    const params = createParams({
      TEST_GATEWAY_TOKEN: serializeStoredProviderConfiguration({
        TEST_GATEWAY_TOKEN: "token-123",
        TEST_GATEWAY_HOST: "example.test",
      }),
    });

    await provider.getResponse(params);

    const [input, init] = fetchMock.mock.calls[0] ?? [];

    expect(String(input)).toBe("https://example.test/v1/chat/completions");
    expect((init as RequestInit).headers as Record<string, string>).toMatchObject({
      Authorization: "Bearer token-123",
    });
  });
});
