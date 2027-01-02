import { NO_STORE } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { getRealtimeProvider } from "~/infrastructure/providers/capabilities/realtime";
import { getSystemModel } from "~/modules/models/application/resolve";
import type { IEnv, IUser } from "~/types";

export async function createOpenAILiveCallResponse({
  env,
  user,
  offer,
  ...call
}: {
  env: IEnv;
  user: IUser;
  model: string;
  offer: string;
  instructions?: string;
  voice?: string;
}): Promise<Response> {
  if (!offer.trim()) {
    throw new AssistantError("Missing WebRTC offer", ErrorType.PARAMS_ERROR);
  }

  const provider = getRealtimeProvider("openai", { env, user });

  if (!provider.answerCall) {
    throw new AssistantError("Live calls are not available", ErrorType.CONFIGURATION_ERROR);
  }

  const answer = await provider.answerCall({
    ...call,
    env,
    user,
    offer: offer.trim(),
    delegationModel: (await getSystemModel(env, user, "liveDelegation"))?.model,
  });

  return new Response(answer, {
    status: 201,
    headers: { "Content-Type": "application/sdp", "Cache-Control": NO_STORE },
  });
}
