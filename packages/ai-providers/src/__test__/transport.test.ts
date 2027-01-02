import { ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { describe, expect, it, vi } from "vitest";

import type { ProviderKeyStore } from "../api-keys.js";
import type { ProviderEnv } from "../env.js";
import { resolveTransport } from "../transport.js";
import { serializeStoredProviderConfiguration } from "../utils/helpers.js";

const baseInput = {
  provider: "anthropic",
  endpoint: "v1/messages",
  headers: {
    Authorization: "Bearer key-123",
    "Content-Type": "application/json",
    "cf-aig-authorization": "platform-token",
    "cf-aig-cache-ttl": "3600",
  },
  env: {} as ProviderEnv,
  isOpenAiCompatible: false,
};

function userGatewayKeyStore(record: Record<string, string>): ProviderKeyStore {
  return {
    hasProviderApiKey: vi.fn(async () => true),
    getProviderApiKey: vi.fn(async () => serializeStoredProviderConfiguration(record)),
  };
}

describe("resolveTransport", () => {
  it("strips gateway headers from direct URL endpoints so platform tokens never leak", async () => {
    const target = await resolveTransport({
      ...baseInput,
      endpoint: "https://api.anthropic.com/v1/messages",
    });

    expect(target.mode).toBe("direct");
    expect(target.url).toBe("https://api.anthropic.com/v1/messages");
    expect(target.headers).toEqual({
      Authorization: "Bearer key-123",
      "Content-Type": "application/json",
    });
    expect(target.gateway).toBe(false);
  });

  it("keeps gateway headers when the URL endpoint is itself a gateway", async () => {
    const target = await resolveTransport({
      ...baseInput,
      endpoint: "https://gateway.ai.cloudflare.com/v1/acct/gw/compat/chat/completions",
    });

    expect(target.mode).toBe("direct");
    expect(target.headers["cf-aig-authorization"]).toBe("platform-token");
  });

  it("composes direct URLs from the declared base and strips gateway headers", async () => {
    const target = await resolveTransport({
      ...baseInput,
      directBaseUrl: "https://api.anthropic.com",
    });

    expect(target.mode).toBe("direct");
    expect(target.url).toBe("https://api.anthropic.com/v1/messages");
    expect(target.headers).toEqual({
      Authorization: "Bearer key-123",
      "Content-Type": "application/json",
    });
    expect(target.gateway).toBe(false);
  });

  it("throws when neither a direct base nor a gateway is configured", async () => {
    await expect(resolveTransport({ ...baseInput })).rejects.toMatchObject({
      type: ErrorType.CONFIGURATION_ERROR,
    });
  });

  it("routes through the user's AI gateway when configured", async () => {
    const target = await resolveTransport({
      ...baseInput,
      directBaseUrl: "https://api.anthropic.com",
      userId: 42,
      keyStore: userGatewayKeyStore({
        CLOUDFLARE_ACCOUNT_ID: "user-acct",
        CLOUDFLARE_GATEWAY_ID: "user-gw",
        CLOUDFLARE_API_TOKEN: "user-token",
      }),
    });

    expect(target.mode).toBe("user-gateway");
    expect(target.url).toBe(
      "https://gateway.ai.cloudflare.com/v1/user-acct/user-gw/anthropic/v1/messages",
    );
    expect(target.headers["cf-aig-authorization"]).toBe("Bearer user-token");
    expect(target.headers.Authorization).toBe("Bearer key-123");
    expect(target.gateway).toBe(true);
  });

  it("uses the compat segment for OpenAI-compatible providers", async () => {
    const target = await resolveTransport({
      ...baseInput,
      provider: "openai",
      endpoint: "chat/completions",
      isOpenAiCompatible: true,
      userId: 42,
      keyStore: userGatewayKeyStore({
        CLOUDFLARE_ACCOUNT_ID: "user-acct",
        CLOUDFLARE_GATEWAY_ID: "user-gw",
        CLOUDFLARE_API_TOKEN: "user-token",
      }),
    });

    expect(target.url).toBe(
      "https://gateway.ai.cloudflare.com/v1/user-acct/user-gw/compat/chat/completions",
    );
  });

  it("rejects gateway identifiers that could redirect provider credentials", async () => {
    await expect(
      resolveTransport({
        ...baseInput,
        userId: 42,
        keyStore: userGatewayKeyStore({
          CLOUDFLARE_ACCOUNT_ID: "user-acct/user-gw/custom-proxy?",
          CLOUDFLARE_GATEWAY_ID: "user-gw",
          CLOUDFLARE_API_TOKEN: "user-token",
        }),
      }),
    ).rejects.toMatchObject({ type: ErrorType.CONFIGURATION_ERROR });
  });

  it("prefers the user gateway over the platform opt-in", async () => {
    const env = { AI_GATEWAY_TOKEN: "platform-token" } as ProviderEnv;

    const target = await resolveTransport({
      ...baseInput,
      env,
      directBaseUrl: "https://api.anthropic.com",
      userId: 42,
      keyStore: userGatewayKeyStore({
        CLOUDFLARE_ACCOUNT_ID: "user-acct",
        CLOUDFLARE_GATEWAY_ID: "user-gw",
        CLOUDFLARE_API_TOKEN: "user-token",
      }),
    });

    expect(target.mode).toBe("user-gateway");
  });

  it("routes through the platform gateway with its token", async () => {
    const getUrl = vi.fn(
      async (segment: string) => `https://gateway.example.com/v1/acct/llm-assistant/${segment}`,
    );
    const env = {
      AI_GATEWAY_TOKEN: "platform-token",
      AI: { gateway: vi.fn(() => ({ getUrl })) },
    } as unknown as ProviderEnv;

    const target = await resolveTransport({
      ...baseInput,
      headers: { Authorization: "Bearer key-123", "Content-Type": "application/json" },
      env,
      directBaseUrl: "https://api.anthropic.com",
    });

    expect(target.mode).toBe("platform-gateway");
    expect(getUrl).toHaveBeenCalledWith("anthropic");
    expect(target.url).toBe(
      "https://gateway.example.com/v1/acct/llm-assistant/anthropic/v1/messages",
    );
    expect(target.headers["cf-aig-authorization"]).toBe("platform-token");
    expect(target.gateway).toBe(true);
  });

  it("routes through the platform gateway when only the AI binding is configured", async () => {
    const env = {
      AI: { gateway: () => ({ getUrl: async () => "https://gateway.example.com/anthropic" }) },
    } as unknown as ProviderEnv;

    const target = await resolveTransport({
      ...baseInput,
      env,
      directBaseUrl: "https://api.anthropic.com",
    });

    expect(target.mode).toBe("platform-gateway");
  });

  it("goes direct when the gateway token is set without the AI binding", async () => {
    const env = { AI_GATEWAY_TOKEN: "platform-token" } as ProviderEnv;

    const target = await resolveTransport({
      ...baseInput,
      env,
      directBaseUrl: "https://api.anthropic.com",
    });

    expect(target.mode).toBe("direct");
    expect(JSON.stringify(target.headers)).not.toContain("platform-token");
  });

  it("falls back to direct when the stored gateway record is incomplete", async () => {
    const target = await resolveTransport({
      ...baseInput,
      directBaseUrl: "https://api.anthropic.com",
      userId: 42,
      keyStore: userGatewayKeyStore({ CLOUDFLARE_API_TOKEN: "only-token" }),
    });

    expect(target.mode).toBe("direct");
    expect(target.url).toBe("https://api.anthropic.com/v1/messages");
  });
});
