import type { Ai, Response as WorkersResponse } from "@cloudflare/workers-types";
import type { MarkdownConversionOptions } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { cloudflareAccountUrl } from "@ngriffin_uk/polychat-utility-server/cloudflare";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { getProviderErrorMessage } from "@ngriffin_uk/polychat-utility-server/provider-errors";

import {
  providerNotConfigured,
  resolveProviderConfiguration,
  type ProviderAccess,
} from "../../../credentials.js";
import { fetchAIResponse } from "../../../fetch.js";
import { resolveAiGatewayId } from "../../../gateway.js";
import type { ProviderRuntime } from "../../../runtime.js";
import { directTarget, gatewayUrl, resolveUserGateway } from "../../../transport.js";
import type {
  DocumentConversionProvider,
  DocumentConversionRequest,
} from "../../conversion/index.js";
import type { InferenceConnectionRequest, InferenceProvider, InferenceRequest } from "../index.js";

const CONFIGURATION_KEYS = ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_KEY"] as const;
const ACCOUNT_DEFAULT_GATEWAY_ID = "default";

type WorkersAiAccess = { binding: Ai } | { accountId: string; apiKey: string };

interface MarkdownConverter {
  toMarkdown(
    files: readonly unknown[],
    options: {
      gateway: { id: string; skipCache: boolean };
      conversionOptions?: MarkdownConversionOptions;
    },
  ): Promise<unknown>;
}

function isByteArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => typeof item === "number");
}

async function readEncodedInput(
  payload: unknown,
): Promise<{ body: ArrayBuffer; contentType: string } | null> {
  return isRecord(payload) &&
    payload.body instanceof ReadableStream &&
    typeof payload.contentType === "string"
    ? { body: await new Response(payload.body).arrayBuffer(), contentType: payload.contentType }
    : null;
}

async function encodeInput(
  input: Record<string, unknown>,
): Promise<{ body: Record<string, unknown> | ArrayBuffer; contentType: string }> {
  const encoded =
    (await readEncodedInput(input.multipart)) ?? (await readEncodedInput(input.audio));

  if (encoded) {
    return encoded;
  }

  if (isByteArray(input.audio)) {
    return {
      body: Uint8Array.from(input.audio).buffer,
      contentType: "application/octet-stream",
    };
  }

  return {
    body: isByteArray(input.image)
      ? {
          ...input,
          image: `data:image/png;base64,${bufferToBase64(Uint8Array.from(input.image))}`,
        }
      : input,
    contentType: "application/json",
  };
}

function readResult(envelope: unknown): unknown {
  if (isRecord(envelope) && envelope.success === true) {
    return envelope.result;
  }

  throw new AssistantError(
    getProviderErrorMessage(isRecord(envelope) ? envelope : null) ??
      "Workers AI returned an unexpected response",
    ErrorType.PROVIDER_ERROR,
    502,
  );
}

function readMarkdown(results: unknown): string {
  const [document]: unknown[] = Array.isArray(results) ? results : [];

  if (isRecord(document) && document.format !== "error" && typeof document.data === "string") {
    return document.data;
  }

  throw new AssistantError(
    isRecord(document) && typeof document.error === "string"
      ? document.error
      : "Workers AI returned no markdown",
    ErrorType.EXTERNAL_API_ERROR,
    502,
  );
}

export class WorkersAiInferenceProvider implements InferenceProvider, DocumentConversionProvider {
  readonly name = "workers-ai";

  constructor(private readonly runtime: ProviderRuntime) {}

  async run({ model, input, gateway, ...request }: InferenceRequest): Promise<unknown> {
    const access = await this.resolveAccess(request);

    if ("binding" in access) {
      return gateway
        ? access.binding.run(model, input, { gateway: { id: resolveAiGatewayId(), ...gateway } })
        : access.binding.run(model, input);
    }

    const { body, contentType } = await encodeInput(input);
    const response = await fetchAIResponse<Response | ReadableStream>(
      this.name,
      directTarget(cloudflareAccountUrl(access.accountId, `ai/run/${model}`), {
        Authorization: `Bearer ${access.apiKey}`,
        "Content-Type": contentType,
      }),
      body,
      { responseType: "raw" },
    );

    if (response instanceof ReadableStream) {
      return response;
    }

    return response.headers.get("Content-Type")?.includes("json")
      ? readResult(await response.json())
      : response.body;
  }

  async connect({
    model,
    input,
    ...request
  }: InferenceConnectionRequest): Promise<Response | WorkersResponse> {
    const access = await this.resolveAccess(request);

    if ("binding" in access) {
      const response: unknown = await access.binding.run(model, input, { websocket: true });

      if (response instanceof Response) {
        return response;
      }

      throw new AssistantError(
        "Workers AI did not open a live connection",
        ErrorType.PROVIDER_ERROR,
        502,
      );
    }

    const userGateway = await resolveUserGateway(
      request.user?.id,
      this.runtime.host.keyStore(request.env),
    );
    const gateway =
      userGateway?.accountId === access.accountId
        ? userGateway
        : { gatewayId: ACCOUNT_DEFAULT_GATEWAY_ID, token: access.apiKey };
    const url = gatewayUrl(access.accountId, gateway.gatewayId, this.name);

    return fetch(`${url}?${new URLSearchParams({ model, ...input })}`, {
      headers: {
        "cf-aig-authorization": `Bearer ${gateway.token}`,
        Authorization: `Bearer ${access.apiKey}`,
        Upgrade: "websocket",
      },
    });
  }

  async toMarkdown({
    name,
    blob,
    options,
    ...request
  }: DocumentConversionRequest): Promise<string> {
    const access = await this.resolveAccess(request);

    if ("binding" in access) {
      const converter: MarkdownConverter = access.binding;

      return readMarkdown(
        await converter.toMarkdown([{ name, blob }], {
          gateway: { id: resolveAiGatewayId(), skipCache: true },
          ...(options ? { conversionOptions: options } : {}),
        }),
      );
    }

    const form = new FormData();

    form.append("files", blob, name);

    if (options) {
      form.append("conversionOptions", JSON.stringify(options));
    }

    return readMarkdown(
      readResult(
        await fetchAIResponse(
          this.name,
          directTarget(cloudflareAccountUrl(access.accountId, "ai/tomarkdown"), {
            Authorization: `Bearer ${access.apiKey}`,
          }),
          form,
        ),
      ),
    );
  }

  private async resolveAccess(request: ProviderAccess): Promise<WorkersAiAccess> {
    const configuration = await resolveProviderConfiguration(
      this.runtime.host,
      request,
      this.name,
      CONFIGURATION_KEYS,
    );

    if (configuration) {
      return {
        accountId: configuration.CLOUDFLARE_ACCOUNT_ID.trim(),
        apiKey: configuration.CLOUDFLARE_API_KEY.trim(),
      };
    }

    if (request.env.AI) {
      return { binding: request.env.AI };
    }

    throw providerNotConfigured(request.env, this.name, CONFIGURATION_KEYS);
  }
}
