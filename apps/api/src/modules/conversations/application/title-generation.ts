import { buildConversationTitlePrompt } from "@ngriffin_uk/polychat-ai-prompts";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { DEFAULT_CONVERSATION_TITLE } from "@ngriffin_uk/polychat-schemas";
import { markdownToPlainText } from "@ngriffin_uk/polychat-utility-core";
import { stripSurroundingQuotes } from "@ngriffin_uk/polychat-utility-server/strings";

import { ai } from "~/infrastructure/ai";
import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { createInitialConversationTitle } from "~/modules/conversations/application/title-source";
import { runWithSystemModel } from "~/modules/models/application/resolve";
import { resolveConversationModelScope } from "~/modules/models/application/scope";
import { toProviderMessages } from "~/modules/responses/application/engine/messages/provider-mapping";
import { sanitiseMessages } from "~/modules/responses/application/engine/messages/sanitise";
import type { Message } from "~/types";

const logger = getLogger({ prefix: "services/conversations/title-generation" });

const TITLE_MAX_MESSAGES = 3;
const TITLE_MAX_LENGTH = 50;
const TITLE_MAX_OUTPUT_TOKENS = 64;

function readGeneratedTitle(text: string): string {
  const [firstLine = ""] = markdownToPlainText(text).split("\n");

  return stripSurroundingQuotes(firstLine);
}

export async function generateConversationTitle(
  context: ServiceContext,
  conversationId: string,
  messages: Message[],
): Promise<string> {
  const runtimeEnv = context.env;
  const user = context.requireUser();
  const messagesToUse = toProviderMessages(sanitiseMessages(messages))
    .filter((message) => message.role === "user" || message.role === "assistant")
    .slice(0, TITLE_MAX_MESSAGES);

  if (!messagesToUse.length) {
    return DEFAULT_CONVERSATION_TITLE;
  }

  try {
    const title = readGeneratedTitle(
      await runWithSystemModel(
        runtimeEnv,
        user,
        "titling",
        ({ model, provider }) =>
          ai.generateText({
            env: runtimeEnv,
            user,
            model,
            provider,
            prompt: buildConversationTitlePrompt({ messages: messagesToUse }),
            max_tokens: TITLE_MAX_OUTPUT_TOKENS,
            reasoning_effort: "none",
            disable_functions: true,
          }),
        await resolveConversationModelScope(runtimeEnv, conversationId),
      ),
    );

    if (!title) {
      return createInitialConversationTitle(messages);
    }

    return title.length > TITLE_MAX_LENGTH
      ? `${title.substring(0, TITLE_MAX_LENGTH - 3)}...`
      : title;
  } catch (error) {
    logger.warn("Every titling model failed, falling back to excerpt", { error });

    return createInitialConversationTitle(messages);
  }
}
