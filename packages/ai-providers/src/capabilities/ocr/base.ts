import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderRuntime } from "../../runtime.js";
import { formatProviderError } from "../../utils/errors.js";
import { requireOcrAccess } from "./access.js";
import {
  buildOcrMarkdown,
  getOcrResponseModel,
  normaliseOcrResponse,
  persistOcrOutput,
  type OcrApiResponse,
} from "./format.js";
import type { OcrExtractionRequest, OcrExtractionResult, OcrProvider } from "./types.js";

const logger = getLogger({ prefix: "lib/providers/ocr" });
const MAX_INLINE_OCR_TEXT_LENGTH = 20_000;

export interface OcrRecognition {
  model: string;
  response: OcrApiResponse;
}

export abstract class BaseOcrProvider implements OcrProvider {
  abstract name: string;
  abstract models: string[];
  protected abstract readonly vendor: string;

  constructor(protected readonly runtime: ProviderRuntime) {}

  protected abstract recognise(
    request: OcrExtractionRequest,
    requestId: string,
  ): Promise<OcrRecognition>;

  protected validateRequest(request: OcrExtractionRequest): void {
    if (!request.document) {
      throw new AssistantError("Document is required", ErrorType.PARAMS_ERROR);
    }
  }

  async extractText(request: OcrExtractionRequest): Promise<OcrExtractionResult> {
    try {
      this.validateRequest(request);
      const { env, user } = request;

      if (!user?.id) {
        throw new AssistantError("User data required", ErrorType.AUTHENTICATION_ERROR);
      }

      await requireOcrAccess(this.runtime.host, { env, user, providerName: this.name });
      const storage = this.runtime.host.storage.forContext({ env, user });

      if (!storage) {
        throw new AssistantError(
          "Storage is not configured for OCR output",
          ErrorType.CONFIGURATION_ERROR,
        );
      }

      const requestId = request.id || generateId();
      const { model, response } = await this.recognise(request, requestId);
      const asset = await persistOcrOutput({
        requestId,
        response,
        outputFormat: request.output_format ?? "markdown",
        storage,
        ownerUserId: user.id,
        projectId: request.projectId,
        conversationId: request.conversationId,
        parentOutputId: request.parentOutputId,
      });

      return {
        model: getOcrResponseModel(response) ?? model,
        ...asset,
        extractedText: buildOcrMarkdown(response).slice(0, MAX_INLINE_OCR_TEXT_LENGTH),
        response: normaliseOcrResponse(response),
      };
    } catch (error) {
      logger.error(`${this.vendor} OCR failed`, { error });

      if (error instanceof AssistantError) {
        throw error;
      }

      throw new AssistantError(
        await formatProviderError(error, `${this.vendor} OCR error`),
        ErrorType.EXTERNAL_API_ERROR,
      );
    }
  }
}
