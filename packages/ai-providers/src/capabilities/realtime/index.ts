import type { CredentialAuthority } from "@ngriffin_uk/polychat-ai-models";
import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";

import type { ProviderEnv, ProviderUser } from "../../env.js";
import type { RealtimeModality, RealtimeTransport } from "./modalities.js";
import type {
  RealtimeTranscriptionConnection,
  RealtimeTranscriptionRequest,
} from "./transcription.js";

export type RealtimeSessionType = "realtime" | "translation" | "transcription";
export type RealtimeTranscriptionDelay = "minimal" | "low" | "medium" | "high" | "xhigh";

export function parseRealtimeTranscriptionDelay(
  delay?: string,
): RealtimeTranscriptionDelay | undefined {
  switch (delay) {
    case "minimal":
    case "low":
    case "medium":
    case "high":
    case "xhigh":
      return delay;
    default:
      return undefined;
  }
}

export interface RealtimeSessionRequest {
  env: ProviderEnv;
  user: ProviderUser;
  credentialAuthority?: CredentialAuthority;
  type: RealtimeSessionType;
  apiBaseUrl?: string;
  model?: string;
  language?: string;
  targetLanguage?: string;
  voice?: string;
  instructions?: string;
  delay?: RealtimeTranscriptionDelay;
  speakerLabels?: boolean;
  vocabulary?: readonly string[];
  transport?: RealtimeTransport;
  inputModalities?: RealtimeModality[];
  outputModalities?: RealtimeModality[];
}

export interface RealtimeProviderConfiguration {
  readonly apiKeyName?: string;
  readonly modelProvider?: string;
}

export interface RealtimeCallRequest {
  env: ProviderEnv;
  user: ProviderUser;
  model: string;
  offer: string;
  instructions?: string;
  voice?: string;
  delegationModel?: string;
}

export interface RealtimeProvider {
  name: string;
  readonly descriptor: RealtimeLiveProviderDescriptor;
  readonly configuration: RealtimeProviderConfiguration;
  models?: string[];
  getApiKey?: (request: RealtimeSessionRequest) => Promise<string>;
  getDefaultModel: (type: RealtimeSessionRequest["type"]) => string;
  createSession(request: RealtimeSessionRequest): Promise<unknown>;
  openTranscription?(
    request: RealtimeTranscriptionRequest,
  ): Promise<RealtimeTranscriptionConnection>;
  answerCall?(request: RealtimeCallRequest): Promise<string>;
}

export {
  parseRealtimeModalities,
  parseRealtimeTransport,
  validateRealtimeModalities,
} from "./modalities.js";
export type { RealtimeModality, RealtimeTransport } from "./modalities.js";
export type {
  RealtimeAudioMessage,
  RealtimeTranscriptionConnection,
  RealtimeTranscriptionRequest,
} from "./transcription.js";
