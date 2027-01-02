import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ChatCompletionParameters } from "../../../types/index.js";
import { GREENPT_API_BASE_URL, GREENPT_API_KEY_ENV } from "../../../utils/greenpt.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

type GreenPtApiOperation = "embeddings";

const GREENPT_OPERATION_ENDPOINTS = {
  embeddings: "embeddings",
} satisfies Record<GreenPtApiOperation, string>;

function getGreenPtApiOperation(modelConfig: ModelConfigItem): GreenPtApiOperation | undefined {
  const operation = modelConfig.apiOperation;

  if (!operation) {
    return undefined;
  }

  if (operation === "embeddings") {
    return operation;
  }

  throw new AssistantError(
    `Unsupported GreenPT API operation ${operation} for ${modelConfig.matchingModel}`,
    ErrorType.CONFIGURATION_ERROR,
  );
}

export class GreenPtProvider extends BaseProvider {
  name = "greenpt";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected getProviderKeyName(): string {
    return GREENPT_API_KEY_ENV;
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const operation = getGreenPtApiOperation(await this.requireModelConfig(params));
    const path = operation ? GREENPT_OPERATION_ENDPOINTS[operation] : "chat/completions";

    return `${GREENPT_API_BASE_URL}/${path}`;
  }

  async mapParameters(params: ChatCompletionParameters) {
    const modelConfig = await this.requireModelConfig(params);

    if (getGreenPtApiOperation(modelConfig) === "embeddings") {
      return {
        model: modelConfig.matchingModel,
        input: params.body?.input,
        ...(params.body?.encoding_format ? { encoding_format: params.body.encoding_format } : {}),
      };
    }

    return await this.defaultMapParameters(params);
  }
}
