import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestRuntime } from "../../../../__test__/test-runtime.js";
import type { ProviderEnv } from "../../../../env.js";
import { createCatalogueModelResolver } from "../../../../model-resolver.js";
import type { TranscriptionRequest } from "../../index.js";
import { WorkersTranscriptionProvider } from "../WorkersTranscriptionProvider.js";

const fetchMock = vi.fn<typeof fetch>();

function createRuntime() {
  return createTestRuntime({
    models: {
      ...createCatalogueModelResolver(),
      getTranscriptionModel: async () => ({
        model: "@cf/openai/whisper-large-v3-turbo",
        provider: "workers-ai",
        transcriptionProvider: "workers-ai",
      }),
    },
  });
}

function createRequest(env: ProviderEnv): TranscriptionRequest {
  return {
    env,
    audio: { kind: "file", file: new Blob(["audio-bytes"], { type: "audio/wav" }) },
    user: { id: 42 },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WorkersTranscriptionProvider access resolution", () => {
  it("transcribes through the AI binding with base64 audio when no credentials are configured", async () => {
    const run = vi.fn(async (_model: string, _body: Record<string, any>) => ({
      text: "Hello from the binding",
    }));
    const env = { AI: { run } } as unknown as ProviderEnv;
    const provider = new WorkersTranscriptionProvider(createRuntime());

    const result = await provider.transcribe(createRequest(env));

    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toBe("@cf/openai/whisper-large-v3-turbo");
    expect(typeof run.mock.calls[0]![1].audio).toBe("string");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.text).toBe("Hello from the binding");
  });

  it("rejects with a configuration error when nothing is configured", async () => {
    const provider = new WorkersTranscriptionProvider(createRuntime());

    await expect(provider.transcribe(createRequest({}))).rejects.toThrow(/not configured/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
