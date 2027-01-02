import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import type { z } from "zod/v4";

import { resolveHostProviderApiKey } from "../../credentials.js";
import type { ProviderEnv } from "../../env.js";
import type { ProviderRuntime } from "../../runtime.js";
import { formatProviderError } from "../../utils/errors.js";
import type { BatchCompletionItem, BatchPoll, BatchProvider } from "./types.js";

const logger = getLogger({ prefix: "ai-providers/batch" });

export abstract class BaseBatchProvider implements BatchProvider {
  abstract readonly name: string;
  protected abstract readonly apiKeyName: string;

  constructor(
    private readonly env: ProviderEnv,
    private readonly runtime: ProviderRuntime,
  ) {}

  abstract submit(items: readonly BatchCompletionItem[]): Promise<{ batchId: string }>;
  abstract poll(batchId: string): Promise<BatchPoll>;

  protected abstract authHeaders(apiKey: string): Record<string, string>;

  protected async request(url: string, body?: FormData | object): Promise<Response> {
    const apiKey = await resolveHostProviderApiKey(this.runtime.host, {
      env: this.env,
      providerName: this.name,
      envKeyName: this.apiKeyName,
      logger,
    });
    const isForm = body instanceof FormData;
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        ...this.authHeaders(apiKey),
        ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
      },
      body: isForm ? body : body && JSON.stringify(body),
    });

    if (!response.ok) {
      throw new AssistantError(
        await formatProviderError(response, `${this.name} batch request failed`),
        ErrorType.EXTERNAL_API_ERROR,
        response.status,
      );
    }

    return response;
  }

  protected async requestJson<T>(
    schema: z.ZodType<T>,
    url: string,
    body?: FormData | object,
  ): Promise<T> {
    const response = await this.request(url, body);

    return schema.parse(await response.json());
  }
}
