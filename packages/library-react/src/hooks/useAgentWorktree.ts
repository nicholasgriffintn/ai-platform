import { desktopExecutionBackend, type DesktopBackend } from "@ngriffin_uk/polychat-library-chat";
import { openBranchPullRequest } from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

const WORKTREE_QUERY_KEY = "agent-worktree";
const WORKTREE_CHANGES_QUERY_KEY = "agent-worktree-changes";

interface AgentWorkspace {
  directoryId: string;
  worktree: Awaited<ReturnType<DesktopBackend["agentWorktree"]>>;
}

export const agentWorktreeQueryOptions = (conversationId: string | undefined, revision: number) =>
  queryOptions({
    queryKey: [WORKTREE_QUERY_KEY, conversationId, revision],
    queryFn: async (): Promise<AgentWorkspace | null> => {
      const backend = desktopExecutionBackend();

      if (!backend || !conversationId) {
        return null;
      }

      const thread = await backend.readAgentThread(conversationId);

      return thread
        ? {
            directoryId: thread.directoryId,
            worktree: await backend.agentWorktree(thread.directoryId, conversationId),
          }
        : null;
    },
  });

export const agentWorktreeChangesQueryOptions = (
  conversationId: string | undefined,
  workspace: AgentWorkspace | null,
  revision: number,
) =>
  queryOptions({
    queryKey: [WORKTREE_CHANGES_QUERY_KEY, conversationId, workspace?.worktree?.path, revision],
    queryFn: async () => {
      const backend = desktopExecutionBackend();
      const worktree = workspace?.worktree;

      if (!backend || !conversationId || !workspace || !worktree) {
        return null;
      }

      const snapshot = await backend.snapshotAgentWorkspace(workspace.directoryId, conversationId);

      return snapshot
        ? backend.agentTurnChanges(
            workspace.directoryId,
            conversationId,
            worktree.baseCommit,
            snapshot,
          )
        : null;
    },
  });

export function useAgentWorktree(conversationId: string | undefined, revision: number) {
  const backend = desktopExecutionBackend();
  const queryClient = useQueryClient();
  const binding = useQuery({
    ...agentWorktreeQueryOptions(conversationId, revision),
    enabled: Boolean(backend && conversationId),
  });
  const workspace = binding.data ?? null;
  const changes = useQuery({
    ...agentWorktreeChangesQueryOptions(conversationId, workspace, revision),
    enabled: Boolean(backend && conversationId && workspace?.worktree),
  });
  const changesKey = [WORKTREE_CHANGES_QUERY_KEY, conversationId];
  const refresh = () => queryClient.invalidateQueries({ queryKey: changesKey });
  const commit = useMutation({
    mutationFn: async (message: string) => {
      if (!backend || !conversationId || !workspace) {
        throw new Error("This conversation has no worktree on this desktop.");
      }

      return backend.commitAgentWorktree(workspace.directoryId, conversationId, message);
    },
    meta: { invalidates: [changesKey], awaitInvalidation: true },
  });
  const pullRequest = useMutation({
    mutationFn: async (request: { title: string; body: string }) => {
      if (!backend || !conversationId || !workspace) {
        throw new Error("This conversation has no worktree on this desktop.");
      }

      return openBranchPullRequest({
        changes: await backend.agentBranchChanges(workspace.directoryId, conversationId),
        title: request.title,
        body: request.body,
      });
    },
  });

  return {
    directoryId: workspace?.directoryId ?? null,
    worktree: workspace?.worktree ?? null,
    changes: changes.data ?? null,
    isLoading: binding.isLoading || changes.isLoading,
    error: binding.error ?? changes.error,
    refresh,
    commit,
    pullRequest,
  };
}
