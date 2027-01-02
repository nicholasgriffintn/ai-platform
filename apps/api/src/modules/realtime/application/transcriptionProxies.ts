import type { RealtimeTranscriptionDelay } from "@ngriffin_uk/polychat-ai-providers";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import type { Context } from "hono";

import { getRealtimeProvider } from "~/infrastructure/providers/capabilities/realtime";
import { providerHost } from "~/infrastructure/providers/host";
import { recordProviderQuotaExhausted } from "~/modules/user/application/provider-quota";
import { UserSettingsRepository } from "~/modules/user/infrastructure/UserSettingsRepository";
import type { IEnv, IUser } from "~/types";

import { resolveRealtimeMaxSessionSeconds } from "./sessionLimits";
import {
  createRealtimeTranscriptionProxyResponse,
  type RealtimeProxySessionEndHandler,
} from "./transcriptionProxy";

const logger = getLogger({ prefix: "modules/realtime/transcription" });

export interface TranscriptionProxyRequest {
  context: Context;
  env: IEnv;
  user: IUser;
  model: string;
  delay?: RealtimeTranscriptionDelay;
  language?: string;
  speakerLabels: boolean;
  waitUntil: (work: Promise<unknown>) => void;
  onSessionEnd: RealtimeProxySessionEndHandler;
}

export async function createTranscriptionProxyResponse(
  providerName: string,
  { context, onSessionEnd, waitUntil, ...request }: TranscriptionProxyRequest,
): Promise<Response> {
  const { env, user } = request;
  const provider = getRealtimeProvider(providerName, { env, user });

  if (!provider.openTranscription) {
    throw new AssistantError(
      `${provider.descriptor.shortLabel} does not offer live transcription`,
      ErrorType.PARAMS_ERROR,
    );
  }

  const settings = await new UserSettingsRepository(env).getUserSettings(user.id);
  const connection = await provider.openTranscription({
    ...request,
    vocabulary: settings?.transcription_vocabulary ?? [],
    onQuotaExhausted: () =>
      waitUntil(
        recordProviderQuotaExhausted(providerHost, env, {
          provider: providerName,
          userId: user.id,
        }).catch((error: unknown) =>
          logger.error("Failed to record provider quota exhaustion", { error, providerName }),
        ),
      ),
  });

  return createRealtimeTranscriptionProxyResponse({
    context,
    connection,
    onSessionEnd,
    providerLabel: provider.descriptor.shortLabel,
    maxSessionDurationMs: resolveRealtimeMaxSessionSeconds(env) * 1000,
  });
}
