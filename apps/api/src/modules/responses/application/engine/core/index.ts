import { ChatOrchestrator } from "~/modules/responses/application/engine/core/ChatOrchestrator";
import type { ChatTurnOptions } from "~/types";

export async function processChatRequest(options: ChatTurnOptions) {
  const orchestrator = new ChatOrchestrator(options.env);

  return await orchestrator.process(options);
}
