import type {
  ModelConfigItem,
  RealtimeLiveProviderDescriptor,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { resolveHostProviderApiKey } from "../../credentials.js";
import type { ProviderRuntime } from "../../runtime.js";
import type {
  RealtimeProvider,
  RealtimeProviderConfiguration,
  RealtimeSessionRequest,
  RealtimeSessionType,
} from "./index.js";
import {
  validateRealtimeModalities,
  type RealtimeModality,
  type RealtimeTransport,
} from "./modalities.js";

export interface RealtimeSessionSupport {
  models: readonly string[];
  input: { supported: readonly RealtimeModality[]; default: RealtimeModality[] };
  output: { supported: readonly RealtimeModality[]; default: RealtimeModality[] };
}

export type RealtimeSessionSupportByType = Record<RealtimeSessionType, RealtimeSessionSupport>;

export abstract class BaseRealtimeProvider implements RealtimeProvider {
  abstract readonly name: string;
  abstract readonly descriptor: RealtimeLiveProviderDescriptor;
  abstract readonly configuration: RealtimeProviderConfiguration;
  abstract readonly models: string[];

  constructor(protected readonly runtime: ProviderRuntime) {}

  abstract getDefaultModel(type: RealtimeSessionType): string;

  abstract createSession(request: RealtimeSessionRequest): Promise<unknown>;

  async getApiKey(
    request: Pick<RealtimeSessionRequest, "env" | "user" | "credentialAuthority">,
  ): Promise<string> {
    const { apiKeyName, modelProvider = this.name } = this.configuration;

    if (!apiKeyName) {
      throw new AssistantError(
        `${this.descriptor.shortLabel} does not use an API key`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return resolveHostProviderApiKey(this.runtime.host, {
      env: request.env,
      providerName: modelProvider,
      envKeyName: apiKeyName,
      userId: request.user.id,
      credentialAuthority: request.credentialAuthority,
    });
  }

  protected async resolveModelConfig(
    request: RealtimeSessionRequest,
    supported: readonly string[],
  ): Promise<ModelConfigItem> {
    const model = request.model || this.getDefaultModel(request.type);

    if (!supported.includes(model)) {
      throw new AssistantError("Invalid model specified", ErrorType.PARAMS_ERROR);
    }

    const modelConfig = await this.runtime.host.models.getModelConfigByModel(model, request.env);

    if (!modelConfig || modelConfig.provider !== this.name) {
      throw new AssistantError(
        `Model configuration not found for ${model}`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return modelConfig;
  }
}

export function resolveSessionTransport(
  request: RealtimeSessionRequest,
  supported: RealtimeTransport,
): RealtimeTransport {
  if (request.transport && request.transport !== supported) {
    throw new AssistantError("Unsupported realtime transport specified", ErrorType.PARAMS_ERROR);
  }

  return supported;
}

export function resolveSessionModalities(
  request: RealtimeSessionRequest,
  { input, output }: RealtimeSessionSupport,
): { inputModalities: RealtimeModality[]; outputModalities: RealtimeModality[] } {
  validateRealtimeModalities({
    requested: request.inputModalities,
    supported: input.supported,
    label: "input",
  });
  validateRealtimeModalities({
    requested: request.outputModalities,
    supported: output.supported,
    label: "output",
  });

  return {
    inputModalities: request.inputModalities ?? input.default,
    outputModalities: request.outputModalities ?? output.default,
  };
}
