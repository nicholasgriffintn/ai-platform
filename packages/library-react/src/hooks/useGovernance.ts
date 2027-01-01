import {
  createTemplate,
  deleteTemplate,
  instantiateProjectStarter,
  instantiateTemplate,
  leaveWorkspace,
  listProjectStarters,
  listWorkspaceAudit,
  listTeamTemplates,
  listWorkspaceTemplates,
  removeWorkspaceMember,
  transferWorkspaceOwnership,
  updateWorkspaceMember,
} from "@ngriffin_uk/polychat-library-client";
import type {
  CreateTemplateInput,
  ProjectDetail,
  WorkspaceRole,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { projectQueryKey, workspaceQueryKey, WORKSPACES_QUERY_KEY } from "./useWorkspaces.js";

export const workspaceAuditQueryOptions = (workspaceId: string) =>
  queryOptions({
    queryKey: ["workspace-audit", workspaceId],
    queryFn: () => listWorkspaceAudit(workspaceId),
  });

export function useWorkspaceAudit(workspaceId: string, enabled = true) {
  return useQuery({ ...workspaceAuditQueryOptions(workspaceId), enabled });
}

export const workspaceTemplatesQueryOptions = (workspaceId: string) =>
  queryOptions({
    queryKey: ["workspace-templates", workspaceId],
    queryFn: () => listWorkspaceTemplates(workspaceId),
  });

export function useWorkspaceTemplates(workspaceId: string, enabled = true) {
  return useQuery({ ...workspaceTemplatesQueryOptions(workspaceId), enabled });
}

export const teamTemplatesQueryOptions = () =>
  queryOptions({ queryKey: ["team-templates"], queryFn: listTeamTemplates });

export function useTeamTemplates(enabled = true) {
  return useQuery({ ...teamTemplatesQueryOptions(), enabled });
}

export const projectStartersQueryOptions = () =>
  queryOptions({ queryKey: ["project-starters"], queryFn: listProjectStarters });

export function useProjectStarters(enabled = true) {
  return useQuery({ ...projectStartersQueryOptions(), enabled });
}

export function useTemplateMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const invalidateKeys = [["workspace-templates", workspaceId]];
  const cacheCreatedProject = (project: ProjectDetail) => {
    queryClient.setQueryData([...projectQueryKey(project.id), project.workspaceId], project);
  };

  return {
    create: useMutation({
      mutationFn: (input: CreateTemplateInput) => createTemplate(input),
      meta: {
        errorToast: "Unable to save project template",
        invalidates: invalidateKeys,
        awaitInvalidation: true,
      },
    }),
    remove: useMutation({
      mutationFn: deleteTemplate,
      meta: {
        errorToast: "The template could not be deleted",
        invalidates: invalidateKeys,
        awaitInvalidation: true,
      },
    }),
    instantiate: useMutation({
      mutationFn: (templateId: string) => instantiateTemplate(templateId, workspaceId),
      onSuccess: cacheCreatedProject,
      meta: { invalidates: [workspaceQueryKey(workspaceId)] },
    }),
    startFromStarter: useMutation({
      mutationFn: (starterSlug: string) => instantiateProjectStarter(starterSlug, workspaceId),
      onSuccess: cacheCreatedProject,
      meta: { invalidates: [workspaceQueryKey(workspaceId)] },
    }),
  };
}

export function useWorkspaceMemberMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const updateCache = (workspace: unknown) =>
    queryClient.setQueryData(workspaceQueryKey(workspaceId), workspace);

  return {
    updateRole: useMutation({
      mutationFn: ({ userId, role }: { userId: number; role: Exclude<WorkspaceRole, "owner"> }) =>
        updateWorkspaceMember(workspaceId, userId, role),
      onSuccess: updateCache,
    }),
    remove: useMutation({
      mutationFn: (userId: number) => removeWorkspaceMember(workspaceId, userId),
      onSuccess: updateCache,
    }),
    transfer: useMutation({
      mutationFn: (userId: number) => transferWorkspaceOwnership(workspaceId, userId),
      onSuccess: updateCache,
    }),
    leave: useMutation({
      mutationFn: () => leaveWorkspace(workspaceId),
      onSuccess: () => {
        queryClient.removeQueries({ queryKey: workspaceQueryKey(workspaceId) });
      },
      meta: { invalidates: [WORKSPACES_QUERY_KEY] },
    }),
  };
}
