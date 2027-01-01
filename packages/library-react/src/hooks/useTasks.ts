import { taskService } from "@ngriffin_uk/polychat-library-client";
import type {
  AdminTaskDetail,
  AdminTasksResponse,
  AdminTaskView,
  CreateTaskResponse,
  GetMemorySynthesisResponse,
  ListPage,
  ListTasksResponse,
  MemorySynthesis,
  TaskMessage,
  TriggerMemorySynthesisRequest,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { liveOrPoll } from "../sync/live-or-poll.js";

export const TASK_QUERY_KEYS = {
  tasks: ["tasks"],
  task: (taskId: string) => ["tasks", taskId],
  synthesis: () => ["memory-synthesis"],
  synthesisHistory: () => ["memory-synthesis-history"],
};

const ACTIVE_TASK_STATUSES = new Set(["pending", "queued", "running"]);
const ADMIN_TASK_REFRESH_MS = 10_000;

export const tasksQueryOptions = () =>
  queryOptions<ListTasksResponse>({
    queryKey: TASK_QUERY_KEYS.tasks,
    queryFn: () => taskService.listTasks(),
    staleTime: 1000 * 10,
  });

export function useTasks({ shouldRefetch = true }) {
  const {
    data: tasksData,
    isLoading: isLoadingTasks,
    error: tasksError,
  } = useQuery({
    ...tasksQueryOptions(),
    refetchInterval: (query) =>
      liveOrPoll(
        query,
        (currentQuery) => {
          if (!shouldRefetch) {
            return false;
          }

          const data = currentQuery.state.data;

          if (!data) {
            return false;
          }

          const hasActiveTasks = data.data.some((task) =>
            ACTIVE_TASK_STATUSES.has(String(task.status)),
          );

          return hasActiveTasks ? 1000 * 30 : false;
        },
        "task.changed",
      ),
  });

  const triggerSynthesisMutation = useMutation<
    CreateTaskResponse,
    Error,
    TriggerMemorySynthesisRequest | undefined
  >({
    mutationFn: async (data) => {
      return await taskService.triggerMemorySynthesis(data);
    },
    meta: { errorToast: "Could not queue memory synthesis", invalidates: [TASK_QUERY_KEYS.tasks] },
  });

  const cancelTaskMutation = useMutation<TaskMessage, Error, string>({
    mutationFn: async (taskId: string) => {
      return await taskService.cancelTask(taskId);
    },
    meta: { invalidates: [TASK_QUERY_KEYS.tasks] },
  });

  return {
    tasks: tasksData?.data ?? [],
    isLoadingTasks,
    tasksError,

    triggerSynthesis: triggerSynthesisMutation.mutate,
    triggerSynthesisAsync: triggerSynthesisMutation.mutateAsync,
    isTriggeringSynthesis: triggerSynthesisMutation.isPending,

    cancelTask: cancelTaskMutation.mutate,
    isCancellingTask: cancelTaskMutation.isPending,
  };
}

export const memorySynthesisQueryOptions = () =>
  queryOptions<GetMemorySynthesisResponse>({
    queryKey: TASK_QUERY_KEYS.synthesis(),
    queryFn: () => taskService.getActiveSynthesis(),
    staleTime: 1000 * 60 * 5,
  });

export const memorySynthesisHistoryQueryOptions = () =>
  queryOptions<ListPage<MemorySynthesis>>({
    queryKey: TASK_QUERY_KEYS.synthesisHistory(),
    queryFn: () => taskService.getSynthesisHistory(10),
    staleTime: 1000 * 60 * 5,
  });

export function useMemorySynthesis() {
  const queryClient = useQueryClient();

  const { data: synthesisData, isLoading: isLoadingSynthesis } = useQuery({
    ...memorySynthesisQueryOptions(),
    refetchInterval: (query) => liveOrPoll(query, 1000 * 30, "task.changed"),
  });

  const { data: historyData, isLoading: isLoadingHistory } = useQuery({
    ...memorySynthesisHistoryQueryOptions(),
    refetchInterval: (query) => liveOrPoll(query, 1000 * 30, "task.changed"),
  });

  return {
    synthesis: synthesisData?.synthesis,
    isLoadingSynthesis,

    history: historyData?.data ?? [],
    isLoadingHistory,

    refresh: () => {
      void queryClient.invalidateQueries({
        queryKey: TASK_QUERY_KEYS.synthesis(),
      });
      void queryClient.invalidateQueries({
        queryKey: TASK_QUERY_KEYS.synthesisHistory(),
      });
    },
  };
}

export const adminTasksQueryOptions = (view: AdminTaskView, taskType: string | undefined) =>
  queryOptions<AdminTasksResponse>({
    queryKey: ["admin-tasks", view, taskType ?? null],
    queryFn: () => taskService.listAdminTasks(view, taskType),
  });

export function useAdminTasks(view: AdminTaskView, taskType: string | undefined, enabled: boolean) {
  return useQuery({
    ...adminTasksQueryOptions(view, taskType),
    enabled,
    refetchInterval: ADMIN_TASK_REFRESH_MS,
  });
}

export const adminTaskQueryOptions = (taskId: string | undefined) =>
  queryOptions<AdminTaskDetail>({
    queryKey: ["admin-tasks", "detail", taskId],
    queryFn: () => taskService.getAdminTask(taskId ?? ""),
  });

export function useAdminTask(taskId: string | undefined, enabled: boolean) {
  return useQuery({
    ...adminTaskQueryOptions(taskId),
    enabled: enabled && Boolean(taskId),
    refetchInterval: ADMIN_TASK_REFRESH_MS,
  });
}

export function useAdminTaskAction() {
  const queryClient = useQueryClient();

  return useMutation<AdminTaskDetail, Error, { taskId: string; action: "retry" | "cancel" }>({
    mutationFn: ({ taskId, action }) => taskService.actOnAdminTask(taskId, action),
    onSuccess: (detail) => {
      queryClient.setQueryData(["admin-tasks", "detail", detail.task.id], detail);
    },
    meta: { invalidates: [["admin-tasks"]] },
  });
}
