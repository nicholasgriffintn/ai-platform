import {
  answerStandup,
  approveSetupPlan,
  archiveSetup,
  assignTask,
  blockTask,
  clearTaskEscalation,
  commentOnTask,
  createInitiative,
  decideHire,
  deleteInitiative,
  escalateTask,
  getProjectTaskThread,
  getStandupDraft,
  getStandupSettings,
  getWorkCosts,
  getWorkInbox,
  getWorkRails,
  getWorkspaceSetup,
  getWorkspaceTeam,
  getWorkspaceTeamDirectory,
  linkTasks,
  listInitiatives,
  listMyTasks,
  listWorkspaceTasks,
  proposeHire,
  raiseCase,
  requestTaskReview,
  resolveCase,
  reviewTask,
  reviseSetupPlan,
  sendCaseReply,
  sendTaskAgain,
  acceptTaskBreakdown,
  setStandupSettings,
  saveTeamTemplate,
  startOnboarding,
  startWorkspaceSetup,
  unlinkTasks,
  updateInitiative,
  updateWorkspace,
  updateWorkspaceTeammate,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import type {
  AnswerStandupInput,
  CreateInitiativeInput,
  ProjectTaskLinkKind,
  ProposeHireInput,
  RaiseCaseInput,
  SetupPlan,
  StandupSettings,
  SaveTeamTemplateInput,
  StartOnboardingInput,
  UpdateInitiativeInput,
  UpdateWorkspaceInput,
  UpdateWorkspaceTeammateInput,
  WorkActor,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { type MutationErrorToast, typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { useLiveOrPoll } from "../sync/live-or-poll.js";
import {
  projectTaskDetailQueryKey,
  projectTasksQueryKey,
  TASK_ATTENTION_QUERY_KEY,
} from "./useProjectTasks.js";
import { WORKSPACES_QUERY_KEY, workspaceQueryKey } from "./useWorkspaces.js";

const WORK_QUERY_ROOT = "work" as const;
const WORK_REFETCH_MS = 30_000;

export const workInboxQueryKey = [WORK_QUERY_ROOT, "inbox"] as const;
export const myTasksQueryKey = [WORK_QUERY_ROOT, "my-tasks"] as const;
export const workspaceTeamQueryKey = (workspaceId: string) =>
  [WORK_QUERY_ROOT, "team", workspaceId] as const;
export const WORKSPACE_TASKS_QUERY_PREFIX = [WORK_QUERY_ROOT, "tasks"] as const;
export const workspaceTasksQueryKey = (workspaceId: string, teammateId?: string) =>
  [...WORKSPACE_TASKS_QUERY_PREFIX, workspaceId, teammateId ?? "all"] as const;
export const initiativesQueryKey = (workspaceId: string) =>
  [WORK_QUERY_ROOT, "initiatives", workspaceId] as const;
export const workCostsQueryKey = (workspaceId: string, period?: string) =>
  period
    ? ([WORK_QUERY_ROOT, "costs", workspaceId, period] as const)
    : ([WORK_QUERY_ROOT, "costs", workspaceId] as const);
export const workRailsQueryKey = (workspaceId: string, hours: number) =>
  [WORK_QUERY_ROOT, "rails", workspaceId, hours] as const;
export const workspaceSetupQueryKey = (workspaceId: string) =>
  [WORK_QUERY_ROOT, "setup", workspaceId] as const;
export const standupSettingsQueryKey = (projectId: string) =>
  [WORK_QUERY_ROOT, "standup", projectId] as const;

function useWorkEnabled(): boolean {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isPro = useChatStore((state) => state.isPro);

  return isAuthenticated && isPro;
}

const ALL_WORK_KEYS = [[WORK_QUERY_ROOT], TASK_ATTENTION_QUERY_KEY];

const taskWorkKeys = (projectId: string, taskId?: string) => [
  workInboxQueryKey,
  myTasksQueryKey,
  WORKSPACE_TASKS_QUERY_PREFIX,
  [WORK_QUERY_ROOT, "initiatives"],
  TASK_ATTENTION_QUERY_KEY,
  projectTasksQueryKey(projectId),
  ...(taskId ? [projectTaskDetailQueryKey(projectId, taskId)] : []),
];

const teamWorkKeys = (workspaceId: string) => [
  workInboxQueryKey,
  workspaceTeamQueryKey(workspaceId),
  [WORK_QUERY_ROOT, "rails", workspaceId],
];

export const workInboxQueryOptions = () =>
  queryOptions({ queryKey: workInboxQueryKey, queryFn: getWorkInbox });

export function useWorkInbox() {
  const enabled = useChatStore((state) => state.isAuthenticated);
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...workInboxQueryOptions(),
    enabled,
    refetchInterval: (query) => liveOrPoll(query, WORK_REFETCH_MS, "attention.changed"),
  });
}

export const myTasksQueryOptions = (includeDone: boolean) =>
  queryOptions({
    queryKey: [...myTasksQueryKey, includeDone],
    queryFn: () => listMyTasks({ include_done: includeDone }),
  });

export function useMyTasks(includeDone = false) {
  const enabled = useWorkEnabled();
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...myTasksQueryOptions(includeDone),
    enabled,
    refetchInterval: (query) => liveOrPoll(query, WORK_REFETCH_MS, "project_task.changed"),
  });
}

export const workspaceTeamQueryOptions = (workspaceId: string) =>
  queryOptions({
    queryKey: workspaceTeamQueryKey(workspaceId),
    queryFn: () => getWorkspaceTeam(workspaceId),
  });

export function useWorkspaceTeam(workspaceId: string) {
  const enabled = useWorkEnabled();

  return useQuery({
    ...workspaceTeamQueryOptions(workspaceId),
    enabled: enabled && Boolean(workspaceId),
    refetchInterval: WORK_REFETCH_MS,
  });
}

export const taskThreadQueryOptions = (projectId: string, taskId: string) =>
  queryOptions({
    queryKey: [...projectTaskDetailQueryKey(projectId, taskId), "thread"],
    queryFn: () => getProjectTaskThread(projectId, taskId),
  });

export function useTaskThread(projectId: string, taskId: string) {
  const enabled = useWorkEnabled();
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...taskThreadQueryOptions(projectId, taskId),
    enabled: enabled && Boolean(projectId && taskId),
    refetchInterval: (query) => liveOrPoll(query, WORK_REFETCH_MS / 3, "project_task.changed"),
  });
}

export const workspaceTeamDirectoryQueryOptions = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceTeamQueryKey(workspaceId), "directory"],
    queryFn: () => getWorkspaceTeamDirectory(workspaceId),
    staleTime: WORK_REFETCH_MS * 2,
  });

export function useWorkspaceTeamDirectory(workspaceId: string) {
  const enabled = useWorkEnabled();

  return useQuery({
    ...workspaceTeamDirectoryQueryOptions(workspaceId),
    enabled: enabled && Boolean(workspaceId),
  });
}

export const workspaceTasksQueryOptions = (workspaceId: string, teammateId?: string) =>
  queryOptions({
    queryKey: workspaceTasksQueryKey(workspaceId, teammateId),
    queryFn: () =>
      listWorkspaceTasks(workspaceId, teammateId ? { owner_teammate_id: teammateId } : {}),
  });

export function useWorkspaceTasks(workspaceId: string, teammateId?: string) {
  const enabled = useWorkEnabled();
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...workspaceTasksQueryOptions(workspaceId, teammateId),
    enabled: enabled && Boolean(workspaceId),
    refetchInterval: (query) => liveOrPoll(query, WORK_REFETCH_MS, "project_task.changed"),
  });
}

export const initiativesQueryOptions = (workspaceId: string) =>
  queryOptions({
    queryKey: initiativesQueryKey(workspaceId),
    queryFn: () => listInitiatives(workspaceId),
  });

export function useInitiatives(workspaceId: string) {
  const enabled = useWorkEnabled();

  return useQuery({
    ...initiativesQueryOptions(workspaceId),
    enabled: enabled && Boolean(workspaceId),
  });
}

export const workCostsQueryOptions = (workspaceId: string, period?: string) =>
  queryOptions({
    queryKey: workCostsQueryKey(workspaceId, period),
    queryFn: () => getWorkCosts(workspaceId, period),
  });

export function useWorkCosts(workspaceId: string, period?: string) {
  const enabled = useWorkEnabled();

  return useQuery({
    ...workCostsQueryOptions(workspaceId, period),
    enabled: enabled && Boolean(workspaceId),
  });
}

export const workRailsQueryOptions = (workspaceId: string, hours: number) =>
  queryOptions({
    queryKey: workRailsQueryKey(workspaceId, hours),
    queryFn: () => getWorkRails(workspaceId, hours),
  });

export function useWorkRails(workspaceId: string, hours = 24) {
  const enabled = useWorkEnabled();

  return useQuery({
    ...workRailsQueryOptions(workspaceId, hours),
    enabled: enabled && Boolean(workspaceId),
    refetchInterval: WORK_REFETCH_MS,
  });
}

export const workspaceSetupQueryOptions = (workspaceId: string) =>
  queryOptions({
    queryKey: workspaceSetupQueryKey(workspaceId),
    queryFn: () => getWorkspaceSetup(workspaceId),
    retry: false,
  });

export function useWorkspaceSetup(workspaceId: string, enabledByCaller = true) {
  const enabled = useWorkEnabled();

  return useQuery({
    ...workspaceSetupQueryOptions(workspaceId),
    enabled: enabled && enabledByCaller && Boolean(workspaceId),
    refetchInterval: (query) => (query.state.data?.setup?.appliedAt ? false : WORK_REFETCH_MS / 3),
  });
}

export const standupSettingsQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: standupSettingsQueryKey(projectId),
    queryFn: () => getStandupSettings(projectId),
  });

export function useStandupSettings(projectId: string) {
  const enabled = useWorkEnabled();
  const queryClient = useQueryClient();
  const query = useQuery({
    ...standupSettingsQueryOptions(projectId),
    enabled: enabled && Boolean(projectId),
  });
  const save = useMutation({
    mutationFn: (settings: StandupSettings) => setStandupSettings(projectId, settings),
    onSuccess: (settings) => queryClient.setQueryData(standupSettingsQueryKey(projectId), settings),
    meta: { errorToast: "Standup could not be saved" },
  });

  return { ...query, save };
}

export const standupDraftQueryOptions = (projectId: string, taskId: string) =>
  queryOptions({
    queryKey: [WORK_QUERY_ROOT, "standup-draft", projectId, taskId],
    queryFn: () => getStandupDraft(projectId, taskId),
    staleTime: Infinity,
  });

export function useStandupDraft(projectId: string, taskId: string, enabledByCaller: boolean) {
  const enabled = useWorkEnabled();

  return useQuery({
    ...standupDraftQueryOptions(projectId, taskId),
    enabled: enabled && enabledByCaller && Boolean(projectId && taskId),
  });
}

export function useWorkTaskActions(projectId: string, taskId: string) {
  const settleKeys = taskWorkKeys(projectId, taskId);

  return {
    comment: useMutation({
      mutationFn: (body: string) => commentOnTask(projectId, taskId, body),
      meta: { invalidates: settleKeys },
    }),
    assign: useMutation({
      mutationFn: (owner: WorkActor) => assignTask(projectId, taskId, owner),
      meta: { invalidates: settleKeys },
    }),
    requestReview: useMutation({
      mutationFn: (input: { reviewer: WorkActor; note: string | null }) =>
        requestTaskReview(projectId, taskId, input.reviewer, input.note),
      meta: { invalidates: settleKeys },
    }),
    review: useMutation({
      mutationFn: (input: { decision: "accept" | "changes"; note: string }) =>
        reviewTask(projectId, taskId, input.decision, input.note),
      meta: { invalidates: settleKeys },
    }),
    block: useMutation({
      mutationFn: (input: { reason: string; unblocker: WorkActor }) =>
        blockTask(projectId, taskId, input.reason, input.unblocker),
      meta: { invalidates: settleKeys },
    }),
    escalate: useMutation({
      mutationFn: (reason: string) => escalateTask(projectId, taskId, reason),
      meta: { invalidates: settleKeys },
    }),
    clearEscalation: useMutation({
      mutationFn: () => clearTaskEscalation(projectId, taskId),
      meta: { invalidates: settleKeys },
    }),
    acceptBreakdown: useMutation({
      mutationFn: (revision: number) => acceptTaskBreakdown(projectId, taskId, revision),
      meta: { invalidates: settleKeys },
    }),
    sendAgain: useMutation({
      mutationFn: () => sendTaskAgain(projectId, taskId),
      meta: { invalidates: settleKeys },
    }),
    resolve: useMutation({
      mutationFn: (resolution: string) => resolveCase(projectId, taskId, resolution),
      meta: { invalidates: settleKeys },
    }),
    sendReply: useMutation({
      mutationFn: (body: string) => sendCaseReply(projectId, taskId, body),
      meta: { invalidates: settleKeys },
    }),
    answerStandup: useMutation({
      mutationFn: (input: AnswerStandupInput) => answerStandup(projectId, taskId, input),
      meta: { invalidates: settleKeys },
    }),
    link: useMutation({
      mutationFn: (input: { toTaskId: string; kind: ProjectTaskLinkKind }) =>
        linkTasks(projectId, taskId, input.toTaskId, input.kind),
      meta: { invalidates: settleKeys },
    }),
    unlink: useMutation({
      mutationFn: (linkId: string) => unlinkTasks(projectId, taskId, linkId),
      meta: { invalidates: settleKeys },
    }),
  };
}

export function useRaiseCase(projectId: string) {
  return useMutation({
    mutationFn: (input: RaiseCaseInput) => raiseCase(projectId, input),
    meta: { invalidates: taskWorkKeys(projectId) },
  });
}

export function useTeamActions(workspaceId: string) {
  const settleKeys = teamWorkKeys(workspaceId);

  return {
    update: useMutation({
      mutationFn: (input: { teammateId: string; changes: UpdateWorkspaceTeammateInput }) =>
        updateWorkspaceTeammate(workspaceId, input.teammateId, input.changes),
      meta: { invalidates: settleKeys },
    }),
    decide: useMutation({
      mutationFn: (input: { teammateId: string; decision: "approve" | "reject" }) =>
        decideHire(workspaceId, input.teammateId, input.decision),
      meta: { errorToast: "That did not work", invalidates: settleKeys },
    }),
    propose: useMutation({
      mutationFn: (input: ProposeHireInput) => proposeHire(workspaceId, input),
      meta: { invalidates: settleKeys },
    }),
  };
}

export function useInitiativeActions(workspaceId: string) {
  const settleKeys = [initiativesQueryKey(workspaceId)];

  return {
    create: useMutation({
      mutationFn: (input: CreateInitiativeInput) => createInitiative(workspaceId, input),
      meta: { invalidates: settleKeys },
    }),
    update: useMutation({
      mutationFn: (input: { initiativeId: string; changes: UpdateInitiativeInput }) =>
        updateInitiative(workspaceId, input.initiativeId, input.changes),
      meta: { invalidates: settleKeys },
    }),
    remove: useMutation({
      mutationFn: (initiativeId: string) => deleteInitiative(workspaceId, initiativeId),
      meta: { invalidates: settleKeys },
    }),
  };
}

export function useSetupActions(workspaceId: string) {
  const settleKeys = [...ALL_WORK_KEYS, WORKSPACES_QUERY_KEY, workspaceQueryKey(workspaceId)];

  return {
    start: useMutation({
      mutationFn: () => startWorkspaceSetup(workspaceId),
      meta: { errorToast: "The lead could not be hired", invalidates: settleKeys },
    }),
    revise: useMutation({
      mutationFn: (input: { plan: SetupPlan; expectedRevision: number | null }) =>
        reviseSetupPlan(workspaceId, input.plan, input.expectedRevision),
      meta: { errorToast: "The plan could not be saved", invalidates: settleKeys },
    }),
    approve: useMutation({
      mutationFn: (revision: number) => approveSetupPlan(workspaceId, revision),
      meta: { errorToast: "The plan could not be applied", invalidates: settleKeys },
    }),
    archive: useMutation({
      mutationFn: () => archiveSetup(workspaceId),
      meta: { invalidates: settleKeys },
    }),
  };
}

export function useStartOnboarding() {
  return useMutation({
    mutationFn: (input: StartOnboardingInput) => startOnboarding(input),
    meta: { invalidates: [...ALL_WORK_KEYS, WORKSPACES_QUERY_KEY] },
  });
}

export function useSaveTeamTemplate(workspaceId: string) {
  return useMutation({
    mutationFn: (input: SaveTeamTemplateInput) => saveTeamTemplate(workspaceId, input),
    meta: { errorToast: "The template could not be saved", invalidates: [["team-templates"]] },
  });
}

export function useUpdateWorkspaceOrganisation(
  workspaceId: string,
  { errorToast }: { errorToast?: MutationErrorToast } = {},
) {
  return useMutation({
    mutationFn: (input: UpdateWorkspaceInput) => updateWorkspace(workspaceId, input),
    meta: {
      errorToast,
      invalidates: [
        workspaceQueryKey(workspaceId),
        initiativesQueryKey(workspaceId),
        workCostsQueryKey(workspaceId),
      ],
    },
  });
}

export function useDecideInboxHire() {
  return useMutation(
    typedMutationOptions({
      mutationFn: (input: {
        workspaceId: string;
        teammateId: string;
        decision: "approve" | "reject";
      }) => decideHire(input.workspaceId, input.teammateId, input.decision),
      meta: { invalidates: ({ workspaceId }) => teamWorkKeys(workspaceId) },
    }),
  );
}
