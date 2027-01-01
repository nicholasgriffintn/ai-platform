import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRuntime } from "../../../../__test__/test-runtime.js";
import type { ProviderKeyStore } from "../../../../api-keys.js";
import type { ProviderEnv } from "../../../../env.js";
import { createCatalogueModelResolver } from "../../../../model-resolver.js";
import type { ChatCompletionParameters } from "../../../../types/index.js";
import { serializeStoredProviderConfiguration } from "../../../../utils/helpers.js";
import { WorkersProvider } from "../workers.js";

const fetchMock = vi.fn<typeof fetch>();

const chatModelConfig = {
  matchingModel: "@cf/meta/llama-3.1-8b-instruct",
  provider: "workers-ai",
  modalities: { input: ["text"], output: ["text"] },
  maxTokens: 8192,
} as ModelConfigItem;

const visionModelConfig = {
  matchingModel: "@cf/llava-hf/llava-1.5-7b-hf",
  provider: "workers-ai",
  modalities: { input: ["image"], output: ["text"] },
  maxTokens: 8192,
} as ModelConfigItem;

function createRuntime(modelConfig: ModelConfigItem, keyStore?: ProviderKeyStore) {
  return createTestRuntime({
    models: {
      ...createCatalogueModelResolver(),
      getModelConfigByMatchingModel: async () => modelConfig,
    },
    ...(keyStore ? { keyStore: () => keyStore } : {}),
  });
}

function createParams(env: ProviderEnv, overrides: Partial<ChatCompletionParameters> = {}) {
  return {
    model: "@cf/meta/llama-3.1-8b-instruct",
    env,
    messages: [{ role: "user", content: "Hello" }],
    ...overrides,
  } as ChatCompletionParameters;
}

const credentials: ProviderEnv = {
  CLOUDFLARE_ACCOUNT_ID: "acct-123",
  CLOUDFLARE_API_KEY: "workers-token",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WorkersProvider REST transport", () => {
  it("runs chat models through the Cloudflare REST API with the configured credentials", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: true, result: { response: "Hello back" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const provider = new WorkersProvider(createRuntime(chatModelConfig));
    const result = await provider.getResponse(createParams(credentials));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;

    expect(String(url)).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acct-123/ai/run/@cf/meta/llama-3.1-8b-instruct",
    );
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: "Bearer workers-token",
      "Content-Type": "application/json",
    });

    const body = JSON.parse(String((init as RequestInit).body));

    expect(body.messages).toEqual([{ role: "user", content: "Hello" }]);
    expect(result).toMatchObject({ response: "Hello back" });
  });

  it("rejects when no credentials are configured", async () => {
    const provider = new WorkersProvider(createRuntime(chatModelConfig));

    await expect(provider.getResponse(createParams({}))).rejects.toThrow(/not configured/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects when the account ID is missing", async () => {
    const provider = new WorkersProvider(createRuntime(chatModelConfig));

    await expect(
      provider.getResponse(createParams({ CLOUDFLARE_API_KEY: "workers-token" })),
    ).rejects.toMatchObject({
      type: ErrorType.CONFIGURATION_ERROR,
      message: expect.stringContaining("CLOUDFLARE_ACCOUNT_ID"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces REST envelope errors as provider errors", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: false, errors: [{ message: "model not found" }] }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const provider = new WorkersProvider(createRuntime(chatModelConfig));

    await expect(provider.getResponse(createParams(credentials))).rejects.toMatchObject({
      type: ErrorType.PROVIDER_ERROR,
      message: expect.stringContaining("model not found"),
    });
  });

  it("converts byte-array image inputs to base64 data URIs", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: true, result: { response: "A cat" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const provider = new WorkersProvider(createRuntime(visionModelConfig));
    const params = createParams(credentials, {
      model: "@cf/llava-hf/llava-1.5-7b-hf",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Describe this" },
            {
              type: "image_url",
              image_url: { url: "data:image/png;base64,QUJD" },
            },
          ],
        },
      ],
    });

    await provider.getResponse(params);

    const [, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(String((init as RequestInit).body));

    expect(typeof body.image).toBe("string");
    expect(body.image).toMatch(/^data:image\/png;base64,/);
  });

  it("passes streaming responses through as streams", async () => {
    fetchMock.mockResolvedValue(
      new Response('data: {"response":"Hello"}\n\n', {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    const provider = new WorkersProvider(createRuntime(chatModelConfig));
    const result = await provider.getResponse(createParams(credentials, { stream: true }));

    const [, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(String((init as RequestInit).body));

    expect(body.stream).toBe(true);
    expect(result).toBeInstanceOf(ReadableStream);
  });
});

describe("WorkersProvider access resolution", () => {
  it("runs models through the AI binding when no credentials are configured", async () => {
    const run = vi.fn(async (_model: string, _body: Record<string, any>) => ({
      response: "Hello back",
    }));
    const env = { AI: { run } } as unknown as ProviderEnv;

    const provider = new WorkersProvider(createRuntime(chatModelConfig));
    const result = await provider.getResponse(createParams(env));

    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toBe("@cf/meta/llama-3.1-8b-instruct");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ response: "Hello back" });
  });

  it("prefers platform env credentials over the AI binding", async () => {
    const run = vi.fn(async () => ({ response: "Hello back" }));
    const env = { ...credentials, AI: { run } } as unknown as ProviderEnv;

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: true, result: { response: "Hello back" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const provider = new WorkersProvider(createRuntime(chatModelConfig));

    await provider.getResponse(createParams(env));

    expect(run).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("prefers the user's stored configuration over the AI binding", async () => {
    const run = vi.fn(async () => ({ response: "Hello back" }));
    const keyStore: ProviderKeyStore = {
      hasProviderApiKey: vi.fn(async () => true),
      getProviderApiKey: vi.fn(async () =>
        serializeStoredProviderConfiguration({
          CLOUDFLARE_ACCOUNT_ID: "user-acct",
          CLOUDFLARE_API_KEY: "user-token",
        }),
      ),
    };
    const env = { AI: { run } } as unknown as ProviderEnv;

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: true, result: { response: "Hello back" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const provider = new WorkersProvider(createRuntime(chatModelConfig, keyStore));
    const result = await provider.getResponse(createParams(env, { context: { user: { id: 42 } } }));

    expect(run).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;

    expect(String(url)).toBe(
      "https://api.cloudflare.com/client/v4/accounts/user-acct/ai/run/@cf/meta/llama-3.1-8b-instruct",
    );
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer user-token" });
    expect(result).toMatchObject({ response: "Hello back" });
  });
});
