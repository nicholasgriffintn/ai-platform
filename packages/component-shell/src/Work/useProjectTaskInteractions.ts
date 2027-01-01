import type { ThreadModeConfig } from "@ngriffin_uk/polychat-component-conversation";
import { useProjectTask, useProjectTasks } from "@ngriffin_uk/polychat-library-react";
import {
  answerUserQuestionsSchema,
  resolveProjectTaskToolApprovalSchema,
} from "@ngriffin_uk/polychat-schemas";
import { useCallback } from "react";
import { toast } from "sonner";

export function useProjectTaskInteractions(projectId: string, currentConversationId?: string) {
  const { tasks, answer, approval } = useProjectTasks(projectId);
  const conversationTask = tasks.find((task) => task.conversationId === currentConversationId);
  const pendingTask = tasks.find(
    (task) =>
      task.conversationId === currentConversationId &&
      task.status === "blocked" &&
      task.blockedReason === "awaiting_input",
  );
  const pendingTaskQuery = useProjectTask(projectId, pendingTask?.id ?? "");
  const pendingApprovalTask = tasks.find(
    (task) =>
      task.conversationId === currentConversationId &&
      task.status === "blocked" &&
      task.blockedReason === "awaiting_approval",
  );

  const handleTaskQuestionInteraction = useCallback<
    NonNullable<ThreadModeConfig["onToolInteraction"]>
  >(
    async (toolName, action, data) => {
      if (action !== "submitPrompt") {
        return false;
      }

      if (pendingApprovalTask) {
        const parsedApproval = resolveProjectTaskToolApprovalSchema.safeParse(data);

        if (!parsedApproval.success) {
          return false;
        }

        await approval.mutateAsync({
          taskId: pendingApprovalTask.id,
          input: parsedApproval.data,
        });
        toast.success(
          parsedApproval.data.resolution === "approved"
            ? "Approved. The task is continuing."
            : "Rejected. The task is continuing without that tool.",
        );

        return true;
      }

      if (toolName !== "ask_user" || !pendingTask) {
        return false;
      }

      const parsed = answerUserQuestionsSchema.safeParse(data);

      if (!parsed.success) {
        throw new Error("The answers could not be read. Refresh the conversation and try again.");
      }

      await answer.mutateAsync({ taskId: pendingTask.id, input: parsed.data });
      toast.success("Answers sent. The task is continuing.");

      return true;
    },
    [answer, approval, pendingApprovalTask, pendingTask],
  );

  return {
    conversationTask,
    onToolInteraction: handleTaskQuestionInteraction,
    pendingQuestions: pendingTaskQuery.data?.pendingQuestions ?? null,
  };
}
