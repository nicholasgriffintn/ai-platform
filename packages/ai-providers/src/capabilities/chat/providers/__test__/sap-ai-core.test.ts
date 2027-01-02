import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRuntime } from "../../../../__test__/test-runtime.js";
import type { ProviderEnv } from "../../../../env.js";
import { createCatalogueModelResolver } from "../../../../model-resolver.js";
import type { ChatCompletionParameters } from "../../../../types/index.js";
import { SapAiCoreProvider } from "../sap-ai-core.js";

const modelConfig: ModelConfigItem = {
  matchingModel: "gpt-4o",
  provider: "sap-ai-core",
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

function createServiceKey(clientid: string, overrides: Record<string, string> = {}): string {
  return JSON.stringify({
    clientid,
    clientsecret: "test-secret",
    url: "https://test.authentication.eu-central-1.hana.ondemand.com",
    apiurl: "https://api.ai.eu-central-1.hana.ondemand.com",
    ...overrides,
  });
}

function createParams(env: ProviderEnv): ChatCompletionParameters {
  return {
    model: "gpt-4o",
    messages: [{ role: "user", content: "Hello" }],
    env,
  };
}

function jsonResponse(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function mockTokenAndChat(token = "test-token"): void {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);

    if (url.endsWith("/oauth/token")) {
      return jsonResponse({ access_token: token, expires_in: 3600 });
    }

    return jsonResponse({
      id: "chatcmpl-test",
      object: "chat.completion",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "Hello from SAP" },
          finish_reason: "stop",
        },
      ],
    });
  });
}

function callsTo(urlPart: string) {
  return fetchMock.mock.calls.filter(([input]) => String(input).includes(urlPart));
}

function singleCallTo(urlPart: string) {
  const calls = callsTo(urlPart);

  if (calls.length !== 1) {
    throw new Error(`Expected exactly one fetch call containing "${urlPart}", got ${calls.length}`);
  }

  const [call] = calls;

  if (!call) {
    throw new Error(`Expected a fetch call containing "${urlPart}"`);
  }

  return call;
}

describe("SapAiCoreProvider", () => {
  it("rejects a malformed AICORE_SERVICE_KEY before any request", async () => {
    const provider = new SapAiCoreProvider(runtime);
    const params = createParams({
      AICORE_SERVICE_KEY: "not-json{",
      AICORE_DEPLOYMENT_ID: "deployment-123",
    });

    await expect(provider.getResponse(params)).rejects.toMatchObject({
      type: ErrorType.CONFIGURATION_ERROR,
      message: expect.stringContaining("not valid JSON"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a service key missing required fields", async () => {
    const provider = new SapAiCoreProvider(runtime);
    const params = createParams({
      AICORE_SERVICE_KEY: JSON.stringify({ clientid: "sb-missing-fields" }),
      AICORE_DEPLOYMENT_ID: "deployment-123",
    });

    await expect(provider.getResponse(params)).rejects.toMatchObject({
      type: ErrorType.CONFIGURATION_ERROR,
      message: expect.stringContaining("clientid, clientsecret, url and apiurl"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects when AICORE_DEPLOYMENT_ID is missing", async () => {
    mockTokenAndChat();
    const provider = new SapAiCoreProvider(runtime);
    const params = createParams({
      AICORE_SERVICE_KEY: createServiceKey("sb-no-deployment"),
    });

    await expect(provider.getResponse(params)).rejects.toMatchObject({
      type: ErrorType.CONFIGURATION_ERROR,
      message: expect.stringContaining("AICORE_DEPLOYMENT_ID"),
    });
    expect(callsTo("/chat/completions")).toHaveLength(0);
  });

  it("exchanges the service key for a token and posts an OpenAI-compatible completion", async () => {
    mockTokenAndChat();
    const provider = new SapAiCoreProvider(runtime);
    const params = createParams({
      AICORE_SERVICE_KEY: createServiceKey("sb-success"),
      AICORE_DEPLOYMENT_ID: "deployment-123",
    });

    const result = await provider.getResponse(params);

    const tokenCall = singleCallTo("/oauth/token");

    expect(String(tokenCall[0])).toBe(
      "https://test.authentication.eu-central-1.hana.ondemand.com/oauth/token",
    );
    const tokenInit = tokenCall[1] as RequestInit;

    expect(tokenInit.method).toBe("POST");
    expect((tokenInit.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(String(tokenInit.body)).toBe(
      "grant_type=client_credentials&client_id=sb-success&client_secret=test-secret",
    );

    const chatCall = singleCallTo("/chat/completions");

    expect(String(chatCall[0])).toBe(
      "https://api.ai.eu-central-1.hana.ondemand.com/v2/inference/deployments/deployment-123/chat/completions?api-version=2024-02-01",
    );
    const chatInit = chatCall[1] as RequestInit;
    const chatHeaders = chatInit.headers as Record<string, string>;

    expect(chatHeaders.Authorization).toBe("Bearer test-token");
    expect(chatHeaders["AI-Resource-Group"]).toBe("default");
    expect(chatHeaders["Content-Type"]).toBe("application/json");

    const body = JSON.parse(String(chatInit.body));

    expect(body.model).toBe("gpt-4o");
    expect(body.messages).toEqual([{ role: "user", content: "Hello" }]);

    expect(result).toMatchObject({ response: "Hello from SAP" });
  });

  it("sends a custom AI-Resource-Group when AICORE_RESOURCE_GROUP is set", async () => {
    mockTokenAndChat();
    const provider = new SapAiCoreProvider(runtime);
    const params = createParams({
      AICORE_SERVICE_KEY: createServiceKey("sb-resource-group"),
      AICORE_DEPLOYMENT_ID: "deployment-123",
      AICORE_RESOURCE_GROUP: "custom-group",
    });

    await provider.getResponse(params);

    const chatCall = singleCallTo("/chat/completions");
    const chatHeaders = (chatCall[1] as RequestInit).headers as Record<string, string>;

    expect(chatHeaders["AI-Resource-Group"]).toBe("custom-group");
  });

  it("caches the OAuth token across requests", async () => {
    mockTokenAndChat();
    const provider = new SapAiCoreProvider(runtime);
    const params = createParams({
      AICORE_SERVICE_KEY: createServiceKey("sb-token-cache"),
      AICORE_DEPLOYMENT_ID: "deployment-123",
    });

    await provider.getResponse(params);
    await provider.getResponse(params);

    expect(callsTo("/oauth/token")).toHaveLength(1);
    expect(callsTo("/chat/completions")).toHaveLength(2);
  });

  it("does not reuse a cached token for a service key with a different secret", async () => {
    mockTokenAndChat();
    const provider = new SapAiCoreProvider(runtime);

    for (const clientsecret of ["owner-secret", "guessed-secret"]) {
      await provider.getResponse(
        createParams({
          AICORE_SERVICE_KEY: createServiceKey("sb-shared-client", { clientsecret }),
          AICORE_DEPLOYMENT_ID: "deployment-123",
        }),
      );
    }

    expect(callsTo("/oauth/token")).toHaveLength(2);
  });

  it("surfaces token endpoint failures as provider errors", async () => {
    fetchMock.mockImplementation(async () => new Response("Unauthorized", { status: 401 }));
    const provider = new SapAiCoreProvider(runtime);
    const params = createParams({
      AICORE_SERVICE_KEY: createServiceKey("sb-token-failure"),
      AICORE_DEPLOYMENT_ID: "deployment-123",
    });

    await expect(provider.getResponse(params)).rejects.toMatchObject({
      type: ErrorType.PROVIDER_ERROR,
      statusCode: 401,
    });
    expect(callsTo("/chat/completions")).toHaveLength(0);
  });
});
