import { useMutationAction, useProjectTasks } from "@ngriffin_uk/polychat-library-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

export function useFileMessageAsTask({
  projectId,
  conversationId,
}: {
  projectId: string;
  conversationId?: string;
}) {
  const [isEnabled, setIsEnabled] = useState(false);
  const { create } = useProjectTasks(projectId);
  const { mutateAsync } = create;
  const { attempt } = useMutationAction();
  const isFiling = create.isPending;

  const file = useCallback(
    (objective: string) =>
      attempt("Unable to file this as a task", async () => {
        const { task } = await mutateAsync({
          objective,
          ...(conversationId ? { originConversationId: conversationId } : {}),
        });

        toast.success(`Filed "${task.objective}" as a task`);
        setIsEnabled(false);
      }),
    [attempt, conversationId, mutateAsync],
  );

  return useMemo(() => ({ isEnabled, setIsEnabled, isFiling, file }), [file, isEnabled, isFiling]);
}
