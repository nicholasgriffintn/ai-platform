import { beforeEach, describe, expect, it, vi } from "vitest";

const getProviderApiKey = vi.hoisted(() => vi.fn());

vi.mock("~/modules/user/infrastructure/UserSettingsRepository", () => ({
  UserSettingsRepository: class {
    getProviderApiKey = getProviderApiKey;
  },
}));

import { readVectorStoreCredentials } from "../../utils/credentials";
import { VectorizeVectorStore } from "../VectorizeVectorStore";

describe("vector store security boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects a missing user credential", async () => {
    getProviderApiKey.mockResolvedValue(null);

    await expect(readVectorStoreCredentials({} as any, 42, "s3vectors")).rejects.toMatchObject({
      type: "CONFIGURATION_ERROR",
    });
  });

  it("rejects an unscoped write before provider mutation", async () => {
    const upsert = vi.fn();
    const store = new VectorizeVectorStore({ upsert } as any);

    await expect(
      store.insert([{ id: "vector-1", values: [0.1], metadata: {} }], {}),
    ).rejects.toMatchObject({ type: "PARAMS_ERROR", statusCode: 400 });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("rejects missing and non-opaque read scopes before provider access", async () => {
    const query = vi.fn();
    const store = new VectorizeVectorStore({ query } as any);

    for (const options of [{}, { scopeTag: "user_kb_42" }]) {
      await expect(store.getMatches([0.1] as any, options)).rejects.toMatchObject({
        type: "PARAMS_ERROR",
        statusCode: 400,
      });
    }

    expect(query).not.toHaveBeenCalled();
  });
});
