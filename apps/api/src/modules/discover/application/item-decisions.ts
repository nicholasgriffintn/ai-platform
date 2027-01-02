import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type {
  DecisionAnswerFor,
  DecisionEntry,
  DecisionQuestion,
  DecisionState,
} from "@ngriffin_uk/polychat-schemas";
import { chunkArray, generateId, truncateSingleLine } from "@ngriffin_uk/polychat-utility-core";
import { mapWithConcurrency } from "@ngriffin_uk/polychat-utility-server/async";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import { ai } from "~/infrastructure/ai";
import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { runWithSystemModel } from "~/modules/models/application/resolve";

const logger = getLogger({ prefix: "discover/item-decisions" });
const DECISION_BATCH = 20;
const DECISION_CONCURRENCY = 2;
const DECISION_TITLE_CHARACTERS = 200;
const DECISION_SUMMARY_CHARACTERS = 300;

export interface DiscoverDecisionItem {
  key: string;
  title: string;
  source: string;
  summary: string;
}

interface DiscoverItemDecision<TQuestion extends DecisionQuestion> {
  name: string;
  question: string;
  state: DecisionState;
  ask: (instructions: DecisionEntry) => TQuestion;
}

async function decideBatch<TQuestion extends DecisionQuestion>(
  context: ServiceContext,
  batch: readonly DiscoverDecisionItem[],
  { name, question, state, ask }: DiscoverItemDecision<TQuestion>,
): Promise<Array<readonly [string, DecisionAnswerFor<TQuestion>]>> {
  try {
    const user = context.requireUser();
    const completionId = `discover_${name}_${generateId()}`;
    const questions: Record<string, TQuestion> = Object.fromEntries(
      batch.map((item, index) => [
        `item_${index}`,
        ask({
          question,
          item: {
            title: truncateSingleLine(item.title, DECISION_TITLE_CHARACTERS),
            source: item.source,
            summary: truncateSingleLine(item.summary, DECISION_SUMMARY_CHARACTERS),
          },
        }),
      ]),
    );
    const decided = await runWithSystemModel(context.env, user, "decision", ({ model, provider }) =>
      ai.decide({
        env: context.env,
        user,
        completion_id: completionId,
        model,
        provider,
        state,
        questions,
      }),
    );

    return batch.flatMap((item, index) => {
      const answer = decided.answers[`item_${index}`];

      return answer ? [[item.key, answer] as const] : [];
    });
  } catch (error) {
    logger.warn("Discover items could not be judged", {
      decision: name,
      error_message: getErrorMessage(error),
    });

    return [];
  }
}

export async function decideDiscoverItems<TQuestion extends DecisionQuestion>(
  context: ServiceContext,
  items: readonly DiscoverDecisionItem[],
  decision: DiscoverItemDecision<TQuestion>,
): Promise<Map<string, DecisionAnswerFor<TQuestion>>> {
  const answers = await mapWithConcurrency(
    chunkArray([...items], DECISION_BATCH),
    DECISION_CONCURRENCY,
    (batch) => decideBatch(context, batch, decision),
  );

  return new Map(answers.flat());
}
