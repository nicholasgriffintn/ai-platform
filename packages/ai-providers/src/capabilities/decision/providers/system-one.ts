import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type {
  DecisionAssets,
  DecisionImageAsset,
  DecisionQuestions,
  DecisionResponse,
  DecisionState,
} from "@ngriffin_uk/polychat-schemas";
import { randomUUIDLike } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { resolveHostProviderApiKey } from "../../../credentials.js";
import type { ProviderEnv, ProviderUser } from "../../../env.js";
import { fetchProviderJson } from "../../../fetch.js";
import { trackProviderMetrics } from "../../../metrics.js";
import type { ProviderRuntime } from "../../../runtime.js";
import type { DecisionProvider, DecisionRequest } from "../../../types/decision.js";
import {
  assertDecisionAssetsReferenced,
  assertNoBoxQuestions,
  assertNoLongContext,
  assertTextOnlyDecisionRequest,
  normaliseDecisionResponse,
  normaliseSystemOneError,
} from "../../../utils/decisions.js";
import { GREENPT_API_KEY_ENV, GREENPT_PROVIDER_NAME } from "../../../utils/greenpt.js";
import { requireRequestModel } from "../../../utils/required-model.js";

const logger = getLogger({ prefix: "lib/decision/system-one" });

export const TYPESAFE_PROVIDER_NAME = "typesafe";
export const TYPESAFE_API_BASE_URL = "https://api.typesafe.ai";
export const GREENPT_SYSTEM_ONE_BASE_URL = "https://api.greenpt.ai";

const IMAGES_HEADER = "TypeSafe-Danger-Zone-Images";
const LONG_CONTEXT_HEADER = "TypeSafe-Danger-Zone-Long-Context";
const SYSTEM_ONE_MAX_ATTEMPTS = 3;
const LEGACY_IMAGE_STATE_KEY = "images";
const BOX_UNSUPPORTED_MODELS = new Set(["jev-1.13.0"]);

const IMAGE_DATA_URL_PATTERN = /^data:(image\/png|image\/jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;

export interface SystemOneVendorCapabilities {
  images: boolean;
  box: boolean;
  longContext: boolean;
}

export interface SystemOneVendor {
  name: string;
  label: string;
  envKeyName: string;
  baseUrl: string;
  baseUrlEnvName?: string;
  capabilities: SystemOneVendorCapabilities;
}

export const TYPESAFE_SYSTEM_ONE: SystemOneVendor = {
  name: TYPESAFE_PROVIDER_NAME,
  label: "TypeSafe",
  envKeyName: "TYPESAFE_API_KEY",
  baseUrl: TYPESAFE_API_BASE_URL,
  baseUrlEnvName: "TYPESAFE_BASE_URL",
  capabilities: { images: true, box: true, longContext: true },
};

export const GREENPT_SYSTEM_ONE: SystemOneVendor = {
  name: GREENPT_PROVIDER_NAME,
  label: "GreenPT",
  envKeyName: GREENPT_API_KEY_ENV,
  baseUrl: GREENPT_SYSTEM_ONE_BASE_URL,
  capabilities: { images: false, box: false, longContext: false },
};

export const SYSTEM_ONE_PROVIDER_NAMES = [TYPESAFE_SYSTEM_ONE.name, GREENPT_SYSTEM_ONE.name];

function resolveBaseUrl(env: ProviderEnv, vendor: SystemOneVendor): string {
  const configured = vendor.baseUrlEnvName ? env[vendor.baseUrlEnvName] : undefined;

  return typeof configured === "string" && configured.trim()
    ? configured.trim().replace(/\/+$/, "")
    : vendor.baseUrl;
}

function hasBoxQuestions(questions: DecisionQuestions): boolean {
  return Object.values(questions).some((question) => question.type === "box");
}

interface TranslatedImage {
  reference: string;
  asset: DecisionImageAsset;
}

function translateLegacyImages(images: readonly string[], provider: string): TranslatedImage[] {
  return images.map((dataUrl, index) => {
    const match = IMAGE_DATA_URL_PATTERN.exec(dataUrl);
    const mime = match?.[1];
    const dataBase64 = match?.[2];

    if (!mime || !dataBase64) {
      throw new AssistantError(
        `${provider} decisions accept PNG or JPEG images as base64 data URLs or through assets`,
        ErrorType.PARAMS_ERROR,
        400,
      );
    }

    return {
      reference: `image-${index + 1}-${randomUUIDLike()}`,
      asset: {
        type: "image",
        format: mime === "image/png" ? "png" : "jpg",
        data_base64: dataBase64,
      },
    };
  });
}

function injectImageReferences(state: DecisionState, references: string[]): DecisionState {
  if (references.length === 0) {
    return state;
  }

  if (typeof state === "string") {
    return `${state}\n\n${references.join("\n")}`;
  }

  if (Array.isArray(state)) {
    return [...state, ...references];
  }

  const existing = state[LEGACY_IMAGE_STATE_KEY];
  const existingReferences = Array.isArray(existing)
    ? existing
    : existing === undefined
      ? []
      : [existing];

  return { ...state, [LEGACY_IMAGE_STATE_KEY]: [...existingReferences, ...references] };
}

export class SystemOneDecisionProvider implements DecisionProvider {
  readonly name: string;

  constructor(
    private readonly vendor: SystemOneVendor,
    private readonly env: ProviderEnv,
    private readonly user: ProviderUser | undefined,
    private readonly runtime: ProviderRuntime,
  ) {
    this.name = vendor.name;
  }

  async decide(request: DecisionRequest): Promise<DecisionResponse> {
    const model = requireRequestModel(request.model, "decision");
    const { capabilities, label } = this.vendor;
    const boxQuestions = hasBoxQuestions(request.questions);

    if (!capabilities.images) {
      assertTextOnlyDecisionRequest(request, label);
      assertNoBoxQuestions(request.questions, label);
      assertNoLongContext(request, label);
    } else {
      if ((request.audio?.length ?? 0) > 0 || (request.videos?.length ?? 0) > 0) {
        throw new AssistantError(
          `${label} decisions judge text and images, not audio or video`,
          ErrorType.PARAMS_ERROR,
          400,
        );
      }

      if (boxQuestions && BOX_UNSUPPORTED_MODELS.has(model)) {
        throw new AssistantError(
          "Box questions require Jev 1.14 or later",
          ErrorType.PARAMS_ERROR,
          400,
        );
      }
    }

    const apiKey = await resolveHostProviderApiKey(this.runtime.host, {
      env: this.env,
      providerName: this.name,
      envKeyName: this.vendor.envKeyName,
      userId: this.user?.id,
      logger,
    });
    const baseUrl = resolveBaseUrl(this.env, this.vendor);

    return trackProviderMetrics(this.runtime.host, {
      provider: this.name,
      model,
      env: this.env,
      userId: this.user?.id,
      completion_id: request.completion_id,
      settings: { questionCount: Object.keys(request.questions).length },
      operation: async () => {
        const translated = capabilities.images
          ? translateLegacyImages(request.images ?? [], label)
          : [];
        const assets: DecisionAssets = {
          ...request.assets,
          ...Object.fromEntries(translated.map(({ reference, asset }) => [reference, asset])),
        };
        const state = capabilities.images
          ? injectImageReferences(
              request.state,
              translated.map(({ reference }) => reference),
            )
          : request.state;
        const assetCount = Object.keys(assets).length;

        if (capabilities.images && assetCount > 0) {
          assertDecisionAssetsReferenced(state, request.questions, assets, label);
        }

        if (boxQuestions && assetCount === 0) {
          throw new AssistantError(
            "Box questions need an image in the state or assets",
            ErrorType.PARAMS_ERROR,
            400,
          );
        }

        const headers: Record<string, string> = {};

        if (capabilities.images && (assetCount > 0 || boxQuestions)) {
          headers[IMAGES_HEADER] = "true";
        }

        if (capabilities.longContext && request.longContext) {
          headers[LONG_CONTEXT_HEADER] = "true";
        }

        try {
          const raw = await fetchProviderJson<unknown>(this.name, `${baseUrl}/v1/systemone`, {
            apiKey,
            headers,
            maxAttempts: SYSTEM_ONE_MAX_ATTEMPTS,
            body: {
              state,
              model,
              questions: request.questions,
              ...(assetCount > 0 ? { assets } : {}),
            },
          });

          return normaliseDecisionResponse(raw, this.name, model);
        } catch (error) {
          throw normaliseSystemOneError(error, label);
        }
      },
    });
  }
}
