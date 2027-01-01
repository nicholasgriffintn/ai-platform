import {
  acceptProjectTask,
  CHATS_QUERY_KEY,
  answerProjectTaskQuestions,
  createProjectTask,
  deleteProjectTask,
  getProjectTask,
  listProjectTasks,
  resolveProjectTaskToolApproval,
  startProjectTask,
  setProjectFlow,
  updateProjectTask,
  listTaskInbox,
  updateTaskInboxReceipts,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import type {
  AnswerUserQuestionsInput,
  CreateProjectTaskInput,
  ProjectFlow,
  ProjectTask,
  ProjectTaskListResponse,
  ResolveProjectTaskToolApprovalInput,
  UpdateProjectTaskInput,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { useLiveOrPoll } from "../sync/live-or-poll.js";

export const projectTasksQueryKey = (projectId: string) => ["project-tasks", projectId] as const;
export const TASK_ATTENTION_QUERY_KEY = ["task-attention"] as const;
export const projectTaskDetailQueryPrefix = (projectId: string) =>
  ["project-task", projectId] as const;
export const projectTaskDetailQueryKey = (projectId: string, taskId: string) =>
  [...projectTaskDetailQueryPrefix(projectId), taskId] as const;

const IDLE_REFETCH_MS = 30_000;
const ACTIVE_REFETCH_MS = 2_000;

function hasWorkInFlight(
  tasks: readonly Pick<ProjectTask, "status" | "blockedReason">[] | undefined,
): boolean {
  return Boolean(
    tasks?.some(
      (task) =>
        task.status === "running" ||
        task.status === "queued" ||
        (task.status === "blocked" &&
          (task.blockedReason === "awaiting_input" || task.blockedReason === "awaiting_approval")),
    ),
  );
}

export function projectTasksRefetchInterval(
  tasks: readonly Pick<ProjectTask, "status" | "blockedReason">[] | undefined,
): number {
  return hasWorkInFlight(tasks) ? ACTIVE_REFETCH_MS : IDLE_REFETCH_MS;
}

export const projectTaskQueryOptions = (projectId: string, taskId: string) =>
  queryOptions({
    queryKey: projectTaskDetailQueryKey(projectId, taskId),
    queryFn: () => getProjectTask(projectId, taskId),
  });

export function useProjectTask(projectId: string, taskId: string) {
  const liveOrPoll = useLiveOrPoll();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isPro = useChatStore((state) => state.isPro);

  return useQuery({
    ...projectTaskQueryOptions(projectId, taskId),
    enabled: Boolean(projectId && taskId) && isAuthenticated && isPro,
    refetchInterval: (query) => {
      const task = query.state.data?.task;

      return liveOrPoll(
        query,
        hasWorkInFlight(task ? [task] : undefined) ? ACTIVE_REFETCH_MS : IDLE_REFETCH_MS,
        "project_task.changed",
      );
    },
    refetchIntervalInBackground: true,
  });
}

export const projectTasksQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: projectTasksQueryKey(projectId),
    queryFn: () => listProjectTasks(projectId),
  });

export function useProjectTasks(projectId: string) {
  const liveOrPoll = useLiveOrPoll();
  const queryClient = useQueryClient();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isPro = useChatStore((state) => state.isPro);

  const query = useQuery({
    ...projectTasksQueryOptions(projectId),
    enabled: Boolean(projectId) && isAuthenticated && isPro,
    refetchInterval: (activeQuery) =>
      liveOrPoll(
        activeQuery,
        (currentQuery) => projectTasksRefetchInterval(currentQuery.state.data?.data),
        "project_task.changed",
      ),
    refetchIntervalInBackground: true,
  });

  const writeTask = (task: ProjectTask) => {
    queryClient.setQueryData<ProjectTaskListResponse>(
      projectTasksQueryKey(projectId),
      (current) => {
        if (!current) {
          return current;
        }

        const exists = current.data.some((candidate) => candidate.id === task.id);

        return {
          ...current,
          data: exists
            ? current.data.map((candidate) => (candidate.id === task.id ? task : candidate))
            : [task, ...current.data],
        };
      },
    );
    queryClient.setQueryData(projectTaskDetailQueryKey(projectId, task.id), (current: unknown) =>
      current && typeof current === "object" ? { ...current, task } : current,
    );
  };

  const invalidateKeys = [
    projectTasksQueryKey(projectId),
    TASK_ATTENTION_QUERY_KEY,
    ["project-task", projectId],
  ];
  const taskChangeKeys = (task: ProjectTask) =>
    task.conversationId ? [...invalidateKeys, ["goal", task.conversationId]] : invalidateKeys;

  const taskConversationKeys = (task: ProjectTask) =>
    task.conversationId
      ? [...taskChangeKeys(task), [CHATS_QUERY_KEY, task.conversationId]]
      : invalidateKeys;

  const create = useMutation(
    typedMutationOptions({
      mutationFn: (input: CreateProjectTaskInput) => createProjectTask(projectId, input),
      onSuccess: ({ task }) => {
        writeTask(task);
      },
      meta: {
        invalidates: (_variables, { task }) => taskChangeKeys(task),
      },
    }),
  );

  const update = useMutation(
    typedMutationOptions({
      mutationFn: ({ taskId, input }: { taskId: string; input: UpdateProjectTaskInput }) =>
        updateProjectTask(projectId, taskId, input),
      onSuccess: ({ task }) => {
        writeTask(task);
      },
      meta: {
        invalidates: (_variables, { task }) => taskChangeKeys(task),
      },
    }),
  );

  const start = useMutation(
    typedMutationOptions({
      mutationFn: (taskId: string) => startProjectTask(projectId, taskId),
      onSuccess: ({ task }) => {
        writeTask(task);
      },
      meta: {
        invalidates: (_variables, { task }) => taskChangeKeys(task),
      },
    }),
  );

  const accept = useMutation(
    typedMutationOptions({
      mutationFn: (taskId: string) => acceptProjectTask(projectId, taskId),
      onSuccess: ({ task }) => {
        writeTask(task);
      },
      meta: {
        errorToast: "Unable to accept this task",
        invalidates: (_variables, { task }) => taskChangeKeys(task),
      },
    }),
  );

  const answer = useMutation(
    typedMutationOptions({
      networkMode: "always",
      mutationFn: ({ taskId, input }: { taskId: string; input: AnswerUserQuestionsInput }) =>
        answerProjectTaskQuestions(projectId, taskId, input),
      onSuccess: ({ task }) => {
        writeTask(task);
      },
      meta: {
        errorToast: "Unable to continue this task",
        invalidates: (_variables, { task }) => taskConversationKeys(task),
        awaitInvalidation: true,
      },
    }),
  );

  const approval = useMutation(
    typedMutationOptions({
      networkMode: "always",
      mutationFn: ({
        taskId,
        input,
      }: {
        taskId: string;
        input: ResolveProjectTaskToolApprovalInput;
      }) => resolveProjectTaskToolApproval(projectId, taskId, input),
      onSuccess: ({ task }) => {
        writeTask(task);
      },
      meta: {
        errorToast: "Unable to continue this task",
        invalidates: (_variables, { task }) => taskConversationKeys(task),
        awaitInvalidation: true,
      },
    }),
  );

  const remove = useMutation({
    mutationFn: (taskId: string) => deleteProjectTask(projectId, taskId),
    onSuccess: (_result, taskId) => {
      queryClient.setQueryData<ProjectTaskListResponse>(
        projectTasksQueryKey(projectId),
        (current) =>
          current
            ? { ...current, data: current.data.filter((task) => task.id !== taskId) }
            : current,
      );
      queryClient.removeQueries({ queryKey: projectTaskDetailQueryKey(projectId, taskId) });
    },
    meta: { errorToast: "Unable to delete this task", invalidates: invalidateKeys },
  });

  const saveFlow = useMutation({
    mutationFn: (flow: ProjectFlow) => setProjectFlow(projectId, flow),
    meta: { errorToast: "Unable to save the pipeline", invalidates: invalidateKeys },
  });

  return {
    tasks: query.data?.data ?? [],
    flow: query.data?.flow ?? null,
    isLoading: query.isLoading,
    error: query.error,
    create,
    update,
    start,
    accept,
    answer,
    approval,
    remove,
    saveFlow,
  };
}

export const taskAttentionQueryOptions = () =>
  queryOptions({ queryKey: TASK_ATTENTION_QUERY_KEY, queryFn: listTaskInbox, staleTime: 30_000 });

export function useTaskAttention() {
  const liveOrPoll = useLiveOrPoll();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isPro = useChatStore((state) => state.isPro);

  const query = useQuery({
    ...taskAttentionQueryOptions(),
    enabled: isAuthenticated && isPro,
    refetchInterval: (activeQuery) => liveOrPoll(activeQuery, 15_000, "project_task.changed"),
  });

  const updateReceipt = useMutation({
    mutationFn: ({ itemIds, action }: { itemIds: string[]; action: "read" | "dismiss" }) =>
      updateTaskInboxReceipts(itemIds, action),
    meta: {
      errorToast: "Unable to update this notification. Please try again.",
      invalidates: [TASK_ATTENTION_QUERY_KEY, ["work", "inbox"]],
      awaitInvalidation: true,
    },
  });

  return {
    items: query.data?.data ?? [],
    unread: query.data?.unread ?? 0,
    isLoading: query.isLoading,
    error: query.error,
    markRead: (itemIds: string[]) => updateReceipt.mutate({ itemIds, action: "read" }),
    dismiss: (itemIds: string[]) => updateReceipt.mutate({ itemIds, action: "dismiss" }),
    refresh: query.refetch,
  };
}
