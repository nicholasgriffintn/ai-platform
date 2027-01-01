import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRuntime } from "../../../../__test__/test-runtime.js";
import type { ProviderEnv } from "../../../../env.js";
import type { ChatCompletionParameters } from "../../../../types/index.js";
import { GitLabDuoProvider } from "../gitlab.js";

const runtime = createTestRuntime();
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

class TestGitLabDuoProvider extends GitLabDuoProvider {
  resolveEndpoint(params: ChatCompletionParameters): Promise<string> {
    return this.getEndpoint(params);
  }

  resolveHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    return this.getHeaders(params);
  }
}

function createParams(env: ProviderEnv): ChatCompletionParameters {
  return { env };
}

function directAccessResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockDirectAccess(body: unknown, status = 200): void {
  fetchMock.mockImplementation(async () => directAccessResponse(body, status));
}

describe("GitLabDuoProvider", () => {
  it("exchanges the PAT for a direct access token and builds gateway headers", async () => {
    mockDirectAccess({
      headers: { "x-api-key": "instance-key", "x-gitlab-feature": "enabled" },
      token: "duo-token",
    });

    const provider = new TestGitLabDuoProvider(runtime);
    const headers = await provider.resolveHeaders(createParams({ GITLAB_TOKEN: "pat-exchange" }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://gitlab.com/api/v4/ai/third_party_agents/direct_access",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer pat-exchange" }),
      }),
    );
    expect(headers).toEqual({
      "x-gitlab-feature": "enabled",
      Authorization: "Bearer duo-token",
      "Content-Type": "application/json",
    });
  });

  it("caches the direct access token per instance URL and PAT", async () => {
    mockDirectAccess({ headers: {}, token: "duo-token" });

    const provider = new TestGitLabDuoProvider(runtime);
    const params = createParams({ GITLAB_TOKEN: "pat-cache" });

    await provider.resolveHeaders(params);
    await provider.resolveHeaders(params);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await provider.resolveHeaders(createParams({ GITLAB_TOKEN: "pat-cache-other" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await provider.resolveHeaders(
      createParams({
        GITLAB_TOKEN: "pat-cache",
        GITLAB_INSTANCE_URL: "https://gitlab.example.com",
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("builds the chat completions endpoint from the AI gateway URL", async () => {
    const provider = new TestGitLabDuoProvider(runtime);

    await expect(provider.resolveEndpoint(createParams({}))).resolves.toBe(
      "https://cloud.gitlab.com/ai/v1/proxy/openai/v1/chat/completions",
    );
    await expect(
      provider.resolveEndpoint(
        createParams({ GITLAB_AI_GATEWAY_URL: "https://gateway.example.com/" }),
      ),
    ).resolves.toBe("https://gateway.example.com/ai/v1/proxy/openai/v1/chat/completions");
  });

  it("uses GITLAB_INSTANCE_URL for the token exchange", async () => {
    mockDirectAccess({ headers: {}, token: "duo-token" });

    const provider = new TestGitLabDuoProvider(runtime);

    await provider.resolveHeaders(
      createParams({
        GITLAB_TOKEN: "pat-instance",
        GITLAB_INSTANCE_URL: "https://gitlab.example.com/",
      }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://gitlab.example.com/api/v4/ai/third_party_agents/direct_access",
      expect.anything(),
    );
  });

  it("surfaces token exchange failures as provider errors", async () => {
    mockDirectAccess({ message: "Forbidden" }, 403);

    const provider = new TestGitLabDuoProvider(runtime);

    await expect(
      provider.resolveHeaders(createParams({ GITLAB_TOKEN: "pat-denied" })),
    ).rejects.toMatchObject({ type: "PROVIDER_ERROR", statusCode: 403 });
  });

  it("fails when the exchange response has no token", async () => {
    mockDirectAccess({ headers: {} });

    const provider = new TestGitLabDuoProvider(runtime);

    await expect(
      provider.resolveHeaders(createParams({ GITLAB_TOKEN: "pat-malformed" })),
    ).rejects.toMatchObject({ type: "PROVIDER_ERROR" });
  });

  it("fails when GITLAB_TOKEN is not configured", async () => {
    const provider = new TestGitLabDuoProvider(runtime);

    await expect(provider.resolveHeaders(createParams({}))).rejects.toThrow("Missing GITLAB_TOKEN");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
