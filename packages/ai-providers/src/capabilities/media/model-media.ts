import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { omitNullishValues } from "@ngriffin_uk/polychat-utility-server/objects";

import { buildInputSchemaInput } from "../../input-schema.js";
import type { ProviderRuntime } from "../../runtime.js";
import { isProviderPayload } from "../../types/index.js";
import { extractGeneratedAsset } from "../../utils/helpers.js";
import { requireRequestModel } from "../../utils/required-model.js";
import type { MediaGenerationRequest, MediaGenerationResult, MediaProvider } from "./index.js";

export abstract class ModelMediaProvider<
  TRequest extends MediaGenerationRequest,
> implements MediaProvider<TRequest> {
  protected abstract readonly medium: string;

  constructor(
    protected readonly runtime: ProviderRuntime,
    readonly name: string,
  ) {}

  protected abstract buildInput(request: TRequest): Record<string, unknown>;

  protected buildPrompt(request: TRequest): string {
    return request.prompt;
  }

  async generate(request: TRequest): Promise<MediaGenerationResult> {
    const modelId = requireRequestModel(request.model, this.medium);
    const modelConfig = await this.runtime.host.models.findModelConfig(modelId, request.env);

    if (!modelConfig) {
      throw new AssistantError(
        `Model configuration not found for ${modelId}`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    const prompt = this.buildPrompt(request);
    const messages = [{ role: "user" as const, content: prompt }];
    const requestedInput = omitNullishValues({
      prompt,
      ...this.buildInput(request),
      ...request.metadata,
    });
    const input = modelConfig.inputSchema?.fields?.length
      ? buildInputSchemaInput({ messages, body: { input: requestedInput } }, modelConfig).input
      : requestedInput;
    const context = { env: request.env, user: request.user };
    const response = await this.runtime.providers
      .resolve("chat", modelConfig.provider, context)
      .getResponse(
        {
          completion_id: request.completion_id,
          app_url: request.app_url,
          model: modelConfig.matchingModel,
          messages,
          body: { input },
          disable_functions: true,
          env: request.env,
          context,
        },
        request.user?.id,
      );
    const asset = extractGeneratedAsset(response);
    const status =
      isProviderPayload(response) && typeof response.status === "string"
        ? response.status
        : undefined;

    if (!asset.url && status !== "in_progress") {
      throw new AssistantError(
        `${modelConfig.name ?? modelId} returned no ${this.medium}`,
        ErrorType.PROVIDER_ERROR,
      );
    }

    return { ...asset, status, metadata: asset, raw: response };
  }
}
