import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRuntime } from "../../../../__test__/test-runtime.js";
import type { ProviderEnv } from "../../../../env.js";
import { createCatalogueModelResolver } from "../../../../model-resolver.js";
import type { ChatCompletionParameters } from "../../../../types/index.js";
import { WatsonxProvider } from "../watsonx.js";

const { fetchAIResponse } = vi.hoisted(() => ({
  fetchAIResponse: vi.fn<(...args: any[]) => Promise<any>>(),
}));

vi.mock("../../../../fetch.js", () => ({ fetchAIResponse }));

const fetchMock = vi.fn<typeof fetch>();

const modelConfig = {
  matchingModel: "ibm/granite-3-3-8b-instruct",
  provider: "watsonx",
  modalities: { input: ["text"], output: ["text"] },
  maxTokens: 8192,
} as ModelConfigItem;

const runtime = createTestRuntime({
  models: {
    ...createCatalogueModelResolver(),
    getModelConfigByMatchingModel: async () => modelConfig,
  },
});

function createParams(env: ProviderEnv): ChatCompletionParameters {
  return {
    model: "ibm/granite-3-3-8b-instruct",
    env,
    messages: [{ role: "user", content: "Hello" }],
  };
}

function mockIamToken(token = "iam-token"): void {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ access_token: token, expires_in: 3600 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  fetchAIResponse.mockResolvedValue({
    choices: [{ message: { role: "assistant", content: "Hello" } }],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WatsonxProvider", () => {
  it("throws a configuration error when WATSONX_AI_PROJECT_ID is missing", async () => {
    const provider = new WatsonxProvider(runtime);

    await expect(
      provider.getResponse(createParams({ WATSONX_AI_APIKEY: "wx-key-missing-project" })),
    ).rejects.toMatchObject({
      type: ErrorType.CONFIGURATION_ERROR,
      message: "Missing WATSONX_AI_PROJECT_ID for watsonx",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchAIResponse).not.toHaveBeenCalled();
  });

  it("throws when WATSONX_AI_APIKEY is missing", async () => {
    const provider = new WatsonxProvider(runtime);

    await expect(
      provider.getResponse(createParams({ WATSONX_AI_PROJECT_ID: "project-123" })),
    ).rejects.toThrow("Missing WATSONX_AI_APIKEY");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchAIResponse).not.toHaveBeenCalled();
  });

  it("exchanges the API key for an IAM token and sends model_id/project_id", async () => {
    mockIamToken();
    const env: ProviderEnv = {
      WATSONX_AI_APIKEY: "wx-key-exchange",
      WATSONX_AI_PROJECT_ID: "project-123",
    };
    const provider = new WatsonxProvider(runtime);

    const result = await provider.getResponse(createParams(env));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [iamUrl, iamRequest] = fetchMock.mock.calls[0]!;

    expect(iamUrl).toBe("https://iam.cloud.ibm.com/identity/token");
    expect(iamRequest?.method).toBe("POST");
    const iamBody = String(iamRequest?.body);

    expect(decodeURIComponent(iamBody)).toContain(
      "grant_type=urn:ibm:params:oauth:grant-type:apikey",
    );
    expect(iamBody).toContain("apikey=wx-key-exchange");

    expect(fetchAIResponse).toHaveBeenCalledTimes(1);
    const [providerName, target, body] = fetchAIResponse.mock.calls[0]!;

    expect(providerName).toBe("watsonx");
    expect(target.mode).toBe("direct");
    expect(target.gateway).toBe(false);
    expect(target.url).toBe("https://us-south.ml.cloud.ibm.com/ml/v1/text/chat?version=2024-10-08");
    expect(target.headers).toMatchObject({
      Authorization: "Bearer iam-token",
      "Content-Type": "application/json",
    });
    expect(body).toMatchObject({
      model_id: "ibm/granite-3-3-8b-instruct",
      project_id: "project-123",
      messages: [{ role: "user", content: "Hello" }],
    });
    expect(body.model).toBeUndefined();
    expect(body.version).toBeUndefined();

    expect(result).toMatchObject({ response: "Hello" });
  });

  it("caches the IAM token across requests", async () => {
    mockIamToken("cached-iam-token");
    const env: ProviderEnv = {
      WATSONX_AI_APIKEY: "wx-key-cache",
      WATSONX_AI_PROJECT_ID: "project-123",
    };
    const provider = new WatsonxProvider(runtime);

    await provider.getResponse(createParams(env));
    await provider.getResponse(createParams(env));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchAIResponse).toHaveBeenCalledTimes(2);
    for (const call of fetchAIResponse.mock.calls) {
      expect(call[1].headers).toMatchObject({ Authorization: "Bearer cached-iam-token" });
    }
  });

  it("honours WATSONX_REGION for the endpoint", async () => {
    mockIamToken();
    const env: ProviderEnv = {
      WATSONX_AI_APIKEY: "wx-key-region",
      WATSONX_AI_PROJECT_ID: "project-123",
      WATSONX_REGION: "eu-de",
    };
    const provider = new WatsonxProvider(runtime);

    await provider.getResponse(createParams(env));

    expect(fetchAIResponse.mock.calls[0]![1].url).toBe(
      "https://eu-de.ml.cloud.ibm.com/ml/v1/text/chat?version=2024-10-08",
    );
  });
});
