import {
  buildCompactionPlan,
  buildFallbackSummary,
  pruneToolHistory,
  selectMessagesForSummary,
  type CompactionMode,
  type PruneResult,
} from "@ngriffin_uk/polychat-ai-agents";
import { buildConversationSummarisePrompt } from "@ngriffin_uk/polychat-ai-prompts";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  compactionStatusLabels,
  type CompactionCoverage,
  type CompactionSummaryStrategy,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";

import { ai } from "~/infrastructure/ai";
import { runWithSystemModel } from "~/modules/models/application/resolve";
import { resolveConversationModelScope } from "~/modules/models/application/scope";
import type { ChatMode, IEnv, Message, IUser } from "~/types";

const logger = getLogger({ prefix: "services/conversations/SessionManager" });

export interface SessionConversationStore {
  persistCompaction(
    conversationId: string,
    snapshotMessage: Message,
    compactionMessage: Message,
    messageIdsToArchive: string[],
  ): Promise<void>;
}

interface SessionManagerConfig {
  env: IEnv;
  conversationManager: SessionConversationStore;
  user?: IUser;
}

export interface CompactSessionInput {
  completionId: string;
  messages: Message[];
  compaction?: CompactionMode;
  mode?: ChatMode;
  modelConfig?: {
    contextWindow?: number;
  };
}

export interface CompactSessionResult {
  messages: Message[];
  compacted: boolean;
  snapshotMessage?: Message;
  compactionMessage?: Message;
}

interface PrunedSession extends PruneResult<Message> {
  applied: boolean;
}

interface SessionSummaryResult {
  summary: string;
  strategy: CompactionSummaryStrategy;
}

export class SessionManager {
  private env: IEnv;
  private conversationManager: SessionConversationStore;
  private user?: IUser;

  constructor(config: SessionManagerConfig) {
    this.env = config.env;
    this.conversationManager = config.conversationManager;
    this.user = config.user;
  }

  public async compact(input: CompactSessionInput): Promise<CompactSessionResult> {
    const windowConfig = {
      mode: input.compaction,
      contextWindow: input.modelConfig?.contextWindow,
    };
    const initialPlan = buildCompactionPlan(input.messages, windowConfig);

    if (!initialPlan.shouldCompact) {
      return {
        messages: input.messages,
        compacted: false,
      };
    }

    const pruned = await this.pruneToolHistory(input);
    const plan = pruned.applied ? buildCompactionPlan(pruned.messages, windowConfig) : initialPlan;

    if (!plan.shouldCompact) {
      logger.info("Pruning spent tool output removed the need to summarise", {
        completion_id: input.completionId,
        tokensBefore: pruned.tokensBefore,
        tokensAfter: pruned.tokensAfter,
        prunedMessages: pruned.ledger.length,
      });

      return {
        messages: pruned.messages,
        compacted: false,
      };
    }

    const summaryResult = await this.createSummary(
      plan.summaryInput,
      plan.messagesToArchive,
      input.mode,
      input.completionId,
    );
    const coverage: CompactionCoverage = {
      coveredMessageIds: plan.messagesToArchive.flatMap((message) =>
        typeof message.id === "string" && message.id.length > 0 ? [message.id] : [],
      ),
      coveredMessageCount: plan.messagesToArchive.length,
      candidateMessageCount: plan.candidateMessageCount,
      summaryInputCharacters: plan.summaryInput.length,
      strategy: summaryResult.strategy,
    };
    const snapshotMessage = this.snapshot(
      summaryResult.summary,
      input.mode || plan.messagesToArchive.at(-1)?.mode,
      this.getSnapshotTimestamp(plan.messagesToKeep[plan.snapshotInsertionIndex]),
      coverage,
    );
    const compactionMessage = this.compactionMarker({
      completionId: input.completionId,
      snapshotMessage,
      compaction: input.compaction ?? "auto",
      mode: input.mode || plan.messagesToArchive.at(-1)?.mode,
      coverage,
    });

    await this.persistCompaction(input.completionId, snapshotMessage, compactionMessage, coverage);

    const compactedMessages = [...plan.messagesToKeep];

    compactedMessages.splice(plan.snapshotInsertionIndex, 0, snapshotMessage);

    return {
      messages: compactedMessages,
      compacted: true,
      snapshotMessage,
      compactionMessage,
    };
  }

  private async pruneToolHistory(input: CompactSessionInput): Promise<PrunedSession> {
    try {
      const result = await pruneToolHistory({
        messages: input.messages,
        decide: ai,
        scope: {
          env: this.env,
          user: this.user,
          completion_id: input.completionId,
        },
      });

      return { ...result, applied: result.ledger.length > 0 };
    } catch (error) {
      logger.warn("Failed to prune spent tool output before compaction", {
        error,
        completion_id: input.completionId,
      });

      return {
        messages: input.messages,
        ledger: [],
        judgedCount: 0,
        tokensBefore: 0,
        tokensAfter: 0,
        applied: false,
      };
    }
  }

  public async summarise(
    messages: Message[],
    mode?: ChatMode,
    conversationId?: string,
  ): Promise<string> {
    if (messages.length === 0) {
      return "Conversation snapshot recorded.";
    }

    const selection = selectMessagesForSummary(messages);

    if (!selection.input) {
      return "Conversation snapshot recorded.";
    }

    return (
      await this.createSummary(selection.input, selection.representedMessages, mode, conversationId)
    ).summary;
  }

  private async createSummary(
    summaryInput: string,
    representedMessages: Message[],
    mode?: ChatMode,
    conversationId?: string,
  ): Promise<SessionSummaryResult> {
    try {
      const modeHint = mode ? `The conversation was in "${mode}" mode.` : "";
      const summary = await runWithSystemModel(
        this.env,
        this.user,
        "compaction",
        ({ model, provider }) =>
          ai.generateText({
            env: this.env,
            user: this.user,
            model,
            provider,
            system: buildConversationSummarisePrompt({ modeHint }),
            prompt: summaryInput,
            reasoning_effort: "none",
            disable_functions: true,
          }),
        await resolveConversationModelScope(this.env, conversationId),
      );

      if (summary.trim()) {
        return {
          summary: summary.trim(),
          strategy: "model_summary",
        };
      }
    } catch (error) {
      logger.warn("Failed to summarise archived messages", {
        error,
        count: representedMessages.length,
      });
    }

    return {
      summary: buildFallbackSummary(representedMessages),
      strategy: "fallback_transcript",
    };
  }

  public snapshot(
    summary: string,
    mode?: ChatMode,
    timestamp = Date.now(),
    coverage?: CompactionCoverage,
  ): Message {
    return {
      id: generateId(),
      role: "assistant",
      content: `Conversation snapshot\n\n${summary}`,
      parts: [
        {
          type: "snapshot",
          title: "Conversation snapshot",
          summary,
          timestamp,
          coverage,
        },
        {
          type: "text",
          text: `Conversation snapshot\n\n${summary}`,
          timestamp,
        },
      ],
      mode,
      timestamp,
    };
  }

  public compactionMarker({
    completionId,
    snapshotMessage,
    compaction,
    mode,
    coverage,
  }: {
    completionId: string;
    snapshotMessage: Message;
    compaction: CompactionMode;
    mode?: ChatMode;
    coverage?: CompactionCoverage;
  }): Message {
    const label =
      compaction === "manual"
        ? compactionStatusLabels.manualCompleted
        : compactionStatusLabels.automaticCompleted;
    const timestamp =
      typeof snapshotMessage.timestamp === "number" ? snapshotMessage.timestamp : Date.now();

    return {
      id: `${snapshotMessage.id}-compaction`,
      completion_id: completionId,
      role: "compaction",
      content: label,
      parts: [
        {
          type: "compaction",
          status: "completed",
          label,
          timestamp,
          coverage,
        },
      ],
      mode,
      timestamp,
    };
  }

  private getSnapshotTimestamp(nextMessage?: Message): number {
    const nextTimestamp = nextMessage?.timestamp;

    if (typeof nextTimestamp !== "number" || !Number.isFinite(nextTimestamp)) {
      return Date.now();
    }

    return Math.max(0, nextTimestamp - 1);
  }

  private async persistCompaction(
    completionId: string,
    snapshotMessage: Message,
    compactionMessage: Message,
    coverage: CompactionCoverage,
  ): Promise<void> {
    const archiveIds = coverage.coveredMessageIds;

    try {
      await this.conversationManager.persistCompaction(
        completionId,
        snapshotMessage,
        compactionMessage,
        compactionMessage.id ? [...archiveIds, compactionMessage.id] : archiveIds,
      );
    } catch (error) {
      logger.warn("Failed to persist session compaction", {
        error,
        completionId,
        archivedCount: archiveIds.length,
      });
      throw error;
    }
  }
}
