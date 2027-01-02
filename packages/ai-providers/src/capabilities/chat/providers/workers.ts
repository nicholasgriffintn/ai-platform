import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import {
  AssistantError,
  ErrorType,
  getErrorMessage,
} from "@ngriffin_uk/polychat-utility-server/errors";
import {
  buildMultipartInput,
  type MultipartInputFile,
} from "@ngriffin_uk/polychat-utility-server/multipart-input";

import { getAiGatewayMetadataHeaders, shouldSkipAiGatewayCache } from "../../../gateway.js";
import { persistGeneratedAsset, readEncodedMedia } from "../../../generated-media.js";
import type { ProviderStorage } from "../../../host.js";
import { buildInputSchemaInput } from "../../../input-schema.js";
import { requireMessages } from "../../../messages.js";
import {
  createCommonParameters,
  createWorkersReasoningParameters,
  getToolsForProvider,
  shouldEnableStreaming,
} from "../../../parameters.js";
import type { ProviderResponse, ChatCompletionParameters, Message } from "../../../types/index.js";
import { workersAdapter } from "../adapters/workers.js";
import { BaseProvider } from "./base.js";

const CHAT_CACHE_TTL_SECONDS = 7200;

type WorkersMediaPayload = {
  prompt: string;
  image?: number[] | string;
  lang?: string;
};

function getModalityFlags(modelConfig?: ModelConfigItem | null) {
  const inputs = modelConfig?.modalities?.input ?? ["text"];
  const outputs = modelConfig?.modalities?.output ?? inputs;

  return {
    supportsTextInput: inputs.includes("text"),
    isImageToText: inputs.includes("image") && outputs.includes("text"),
    isImageToImage: inputs.includes("image") && outputs.includes("image"),
    isTextToImage: !inputs.includes("image") && outputs.includes("image"),
    isTextToSpeech:
      inputs.includes("text") && (outputs.includes("audio") || outputs.includes("speech")),
  };
}

function getContentImage(content: Message["content"]) {
  if (Array.isArray(content)) {
    const imageItem = content.find((item) => item.type === "image_url" && item.image_url?.url);

    if (imageItem?.image_url?.url) {
      return imageItem.image_url.url;
    }

    const inlineImageItem = content.find((item) => typeof item.image === "string");

    if (typeof inlineImageItem?.image === "string") {
      return inlineImageItem.image;
    }

    return null;
  }

  if (isRecord(content) && typeof content.image === "string") {
    return content.image;
  }

  return null;
}

function getContentText(content: Message["content"]) {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    const textItem = content.find((item) => typeof item.text === "string");

    return typeof textItem?.text === "string" ? textItem.text : "";
  }

  return isRecord(content) && typeof content.text === "string" ? content.text : "";
}

function decodeBase64ImageData(base64Data: string) {
  const payload = base64Data.startsWith("data:") ? base64Data.split(",", 2)[1] || "" : base64Data;
  const binary = atob(payload);
  const array = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    array[i] = binary.charCodeAt(i);
  }

  if (array.length === 0) {
    throw new AssistantError("No image data found after processing", ErrorType.PARAMS_ERROR);
  }

  return Array.from(array);
}

const GENERATED_MEDIA = {
  image: {
    field: "image",
    extension: "png",
    mimeType: "image/png",
    response: "Image Generated.",
  },
  audio: {
    field: "audio",
    extension: "mp3",
    mimeType: "audio/mpeg",
    response: "Audio Generated.",
  },
} as const;

type GeneratedOutput = ReadableStream | string | ArrayBuffer | Uint8Array;

function isGeneratedOutput(value: unknown): value is GeneratedOutput {
  return (
    typeof value === "string" ||
    value instanceof ArrayBuffer ||
    value instanceof Uint8Array ||
    value instanceof ReadableStream
  );
}

function getGeneratedOutput(
  modelResponse: unknown,
  field: "image" | "audio",
  useWholeResponse: boolean,
): GeneratedOutput | undefined {
  if (isRecord(modelResponse) && isGeneratedOutput(modelResponse[field])) {
    return modelResponse[field];
  }

  return useWholeResponse && isGeneratedOutput(modelResponse) ? modelResponse : undefined;
}

function readDescription(modelResponse: unknown) {
  return isRecord(modelResponse) &&
    typeof modelResponse.description === "string" &&
    modelResponse.description
    ? { response: modelResponse.description, data: modelResponse }
    : undefined;
}

function toMultipartImage(
  imageData: NonNullable<WorkersMediaPayload["image"]>,
): MultipartInputFile {
  const source = typeof imageData === "string" ? atob(imageData) : imageData;
  const buffer = new ArrayBuffer(source.length);
  const view = new Uint8Array(buffer);

  for (let index = 0; index < source.length; index += 1) {
    view[index] = typeof source === "string" ? source.charCodeAt(index) : (source[index] ?? 0);
  }

  return { field: "input_image_0", data: buffer, filename: "image.png", contentType: "image/png" };
}

export class WorkersProvider extends BaseProvider {
  name = "workers-ai";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = workersAdapter;

  protected getProviderKeyName(): string {
    return "CLOUDFLARE_API_KEY";
  }

  protected async getEndpoint(): Promise<string> {
    return "";
  }

  protected async getHeaders(): Promise<Record<string, string>> {
    return {};
  }

  async mapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const modelConfig = await this.requireModelConfig(params);

    if (params.body?.input && modelConfig.inputSchema?.fields?.length) {
      const { input } = buildInputSchemaInput(params, modelConfig);
      const fields = typeof input === "string" ? { prompt: input } : input;

      return modelConfig.inputFormat === "multipart" ? buildMultipartInput(fields) : fields;
    }

    const flags = getModalityFlags(modelConfig);
    const shouldUseMediaPayload =
      flags.isTextToImage ||
      flags.isTextToSpeech ||
      flags.isImageToImage ||
      (flags.isImageToText && !flags.supportsTextInput);

    let imageData: WorkersMediaPayload["image"];

    if (shouldUseMediaPayload) {
      const messages = requireMessages(params);
      const [firstMessage, secondMessage] = messages;

      if (messages.length > 2 || (messages.length === 2 && firstMessage?.role !== "system")) {
        throw new AssistantError(
          "You cannot use images with more than 2 user messages, Please start a new conversation.",
          ErrorType.PARAMS_ERROR,
        );
      }

      try {
        const imageContent = messages
          .map((message) => getContentImage(message.content))
          .find((candidate): candidate is string => Boolean(candidate));

        if (imageContent) {
          const isUrl = imageContent.startsWith("http");

          if (flags.isImageToText) {
            let base64Data: string | null = null;

            if (isUrl) {
              if (!assetsUrl) {
                throw new AssistantError(
                  "Assets URL is required for image URL processing",
                  ErrorType.CONFIGURATION_ERROR,
                );
              }

              const isFirstPartyUrl = imageContent.startsWith(assetsUrl);

              if (!isFirstPartyUrl) {
                throw new AssistantError(
                  "Image URL must be from the same domain as the assets URL",
                  ErrorType.PARAMS_ERROR,
                );
              }

              if (!storageService) {
                throw new AssistantError(
                  "Storage service is required for image URL processing",
                  ErrorType.CONFIGURATION_ERROR,
                );
              }

              base64Data = await storageService.getPrivateAssetImageDataUrl(
                imageContent,
                params.context?.user?.id,
                assetsUrl,
              );
            } else {
              base64Data = imageContent;
            }

            if (!base64Data) {
              throw new AssistantError("No image data found", ErrorType.PARAMS_ERROR);
            }

            try {
              imageData = decodeBase64ImageData(base64Data);
            } catch (binaryError) {
              throw new AssistantError(
                `Failed to process image data: ${getErrorMessage(binaryError)}`,
                ErrorType.PARAMS_ERROR,
              );
            }
          }
        } else {
          imageData = imageContent;
        }
      } catch (error) {
        throw new AssistantError(
          `Error processing image data: ${getErrorMessage(error)}`,
          ErrorType.PARAMS_ERROR,
        );
      }

      let prompt = "";

      if (firstMessage && secondMessage && firstMessage.role === "system") {
        prompt = `${getContentText(firstMessage.content)}\n\n${getContentText(secondMessage.content)}`;
      } else if (firstMessage) {
        prompt = getContentText(firstMessage.content);
      }

      if (flags.isTextToSpeech) {
        return {
          prompt: prompt || "",
          lang: params.lang ?? "en",
        };
      }

      if (!imageData && !flags.isTextToImage) {
        throw new AssistantError("No image data found in the request", ErrorType.PARAMS_ERROR);
      }

      if (modelConfig.inputFormat === "multipart") {
        const requested = isRecord(params.body?.input) ? params.body.input : {};

        return await buildMultipartInput(
          { prompt, width: requested.width, height: requested.height, seed: requested.seed },
          imageData ? [toMultipartImage(imageData)] : [],
        );
      }

      if (!prompt) {
        const result: WorkersMediaPayload = { prompt: "" };

        if (imageData) {
          result.image = imageData;
        }

        return result;
      }

      const result: WorkersMediaPayload = { prompt };

      if (imageData) {
        result.image = imageData;
      }

      return result;
    }

    const commonParams = createCommonParameters(
      params,
      modelConfig,
      this.name,
      this.isOpenAiCompatible,
    );

    const streamingParams = shouldEnableStreaming(
      modelConfig,
      this.supportsStreaming,
      params.stream ?? false,
    )
      ? { stream: true }
      : {};

    const toolsParams = getToolsForProvider(params, modelConfig, this.name);
    const supportsToolCalls = modelConfig?.supportsToolCalls || false;

    const toolConfig = supportsToolCalls && toolsParams.tools ? toolsParams : {};

    return {
      ...commonParams,
      ...createWorkersReasoningParameters(params, modelConfig),
      ...streamingParams,
      ...toolConfig,
      stop: params.stop,
      n: params.n,
      random_seed: params.seed,
      messages: params.messages,
    };
  }

  protected async performRequest(
    params: ChatCompletionParameters,
    modelConfig: ModelConfigItem,
    _headers: Record<string, string>,
    userId?: number,
  ): Promise<ProviderResponse> {
    const { env } = params;
    const model = this.requireModel(params);
    const body = await this.mapParameters(
      params,
      this.runtime.host.storage.forEnv(env),
      env.API_BASE_URL,
    );
    const modelResponse = await this.runtime.providers
      .resolve("inference", this.name, { env })
      .run({
        env,
        user: params.context?.user,
        credentialAuthority: params.credentialAuthority,
        model,
        input: body,
        gateway: {
          skipCache: shouldSkipAiGatewayCache(params),
          cacheTtl: CHAT_CACHE_TTL_SECONDS,
          metadata: getAiGatewayMetadataHeaders(params),
        },
      });
    const result =
      (await this.storeGeneratedMedia(modelResponse, modelConfig, params)) ??
      readDescription(modelResponse) ??
      modelResponse;

    return body.stream && isRecord(result) ? result : this.formatResponse(result, params, userId);
  }

  private async storeGeneratedMedia(
    modelResponse: unknown,
    modelConfig: ModelConfigItem,
    params: ChatCompletionParameters,
  ): Promise<Record<string, unknown> | undefined> {
    const flags = getModalityFlags(modelConfig);
    const producesWholeResponse = {
      image: flags.isTextToImage || flags.isImageToImage,
      audio: flags.isTextToSpeech,
    };

    for (const [type, media] of Object.entries(GENERATED_MEDIA)) {
      const output = getGeneratedOutput(
        modelResponse,
        media.field,
        producesWholeResponse[media.field],
      );

      if (!output) {
        continue;
      }

      const { outputId, url, key } = await persistGeneratedAsset({
        mediaContext: {
          storage: this.runtime.host.storage.forContext({
            env: params.env,
            user: params.context?.user,
          }),
          model: params.model,
          completionId: params.completion_id,
          userId: params.context?.user?.id,
        },
        data: await readEncodedMedia(output),
        extension: media.extension,
        mimeType: media.mimeType,
        filename: `${type}.${media.extension}`,
      });

      return { response: media.response, data: { attachments: [{ type, outputId, url, key }] } };
    }

    return undefined;
  }
}
