import {
  createSkill,
  createTeachingSkillDraft,
  deleteSkill,
  fetchPersonalSkills,
  getSkill,
  getSkillHistory,
  promoteSkillDraft,
  rollbackSkill,
  saveSkillDraft,
  setPersonalSkillEnabled,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import type {
  AuthoredSkillDraftInput,
  AuthoredSkillPromotionInput,
  AuthoredSkillRollbackInput,
  SkillAvailabilityResponse,
  TeachingSkillDraftInput,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { capabilityCatalogQueryKey } from "../hooks/useCapabilityCatalog.js";
import { projectQueryKey } from "../hooks/useWorkspaces.js";

export const PERSONAL_SKILLS_QUERY_KEY = ["personalSkills"];

export const authoredSkillQueryKey = (skillId: string, projectId?: string) =>
  ["authoredSkill", projectId ?? "personal", skillId] as const;

export const authoredSkillHistoryQueryKey = (skillId: string, projectId?: string) =>
  ["authoredSkillHistory", projectId ?? "personal", skillId] as const;

const skillScopeKeys = (projectId?: string) => [
  capabilityCatalogQueryKey(projectId),
  projectId ? projectQueryKey(projectId) : PERSONAL_SKILLS_QUERY_KEY,
];

export const personalSkillsQueryOptions = () =>
  queryOptions({
    queryKey: PERSONAL_SKILLS_QUERY_KEY,
    queryFn: fetchPersonalSkills,
    staleTime: 1000 * 60 * 5,
  });

export function usePersonalSkills(enabled = true) {
  const queryClient = useQueryClient();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const query = useQuery({ ...personalSkillsQueryOptions(), enabled: enabled && isAuthenticated });
  const setEnabled = useMutation({
    mutationFn: ({ skillId, enabled: nextEnabled }: { skillId: string; enabled: boolean }) =>
      setPersonalSkillEnabled(skillId, nextEnabled),
    onSuccess: (saved) => {
      queryClient.setQueryData<SkillAvailabilityResponse>(
        PERSONAL_SKILLS_QUERY_KEY,
        (current) =>
          current && {
            skills: current.skills.map((skill) => (skill.id === saved.id ? saved : skill)),
          },
      );
    },
  });

  return { query, setEnabled };
}

export function useAddSkill(projectId?: string) {
  return useMutation({
    mutationFn: (content: string) => createSkill(content, projectId),
    meta: { invalidates: skillScopeKeys(projectId), awaitInvalidation: true },
  });
}

export function useCreateTeachingSkillDraft() {
  return useMutation({
    mutationFn: (input: TeachingSkillDraftInput) => createTeachingSkillDraft(input),
    meta: { invalidates: skillScopeKeys(), awaitInvalidation: true },
  });
}

export function useDeleteSkill(projectId?: string) {
  return useMutation({
    mutationFn: (skillId: string) => deleteSkill(skillId, projectId),
    meta: { invalidates: skillScopeKeys(projectId), awaitInvalidation: true },
  });
}

export const authoredSkillQueryOptions = (skillId: string, projectId?: string) =>
  queryOptions({
    queryKey: authoredSkillQueryKey(skillId, projectId),
    queryFn: () => getSkill(skillId, projectId),
    staleTime: 1000 * 30,
  });

export function useAuthoredSkill(skillId: string, projectId?: string) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);

  return useQuery({
    ...authoredSkillQueryOptions(skillId, projectId),
    enabled: isAuthenticated && Boolean(skillId),
  });
}

export const authoredSkillHistoryQueryOptions = (skillId: string, projectId?: string) =>
  queryOptions({
    queryKey: authoredSkillHistoryQueryKey(skillId, projectId),
    queryFn: () => getSkillHistory(skillId, projectId),
    staleTime: 1000 * 30,
  });

export function useAuthoredSkillHistory(skillId: string, projectId?: string) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);

  return useQuery({
    ...authoredSkillHistoryQueryOptions(skillId, projectId),
    enabled: isAuthenticated && Boolean(skillId),
  });
}

const authoredSkillChangeKeys = (skillId: string, projectId?: string) => [
  authoredSkillQueryKey(skillId, projectId),
  authoredSkillHistoryQueryKey(skillId, projectId),
  ...skillScopeKeys(projectId),
];

export function useSaveSkillDraft(skillId: string, projectId?: string) {
  return useMutation({
    mutationFn: (input: AuthoredSkillDraftInput) => saveSkillDraft(skillId, input, projectId),
    meta: {
      errorToast: "Could not save the draft.",
      invalidates: authoredSkillChangeKeys(skillId, projectId),
      awaitInvalidation: true,
    },
  });
}

export function usePromoteSkillDraft(skillId: string, projectId?: string) {
  return useMutation({
    mutationFn: (input: AuthoredSkillPromotionInput) =>
      promoteSkillDraft(skillId, input, projectId),
    meta: {
      errorToast: "Could not publish the revision.",
      invalidates: authoredSkillChangeKeys(skillId, projectId),
      awaitInvalidation: true,
    },
  });
}

export function useRollbackSkill(skillId: string, projectId?: string) {
  return useMutation({
    mutationFn: (input: AuthoredSkillRollbackInput) => rollbackSkill(skillId, input, projectId),
    meta: {
      errorToast: "Could not restore the revision.",
      invalidates: authoredSkillChangeKeys(skillId, projectId),
      awaitInvalidation: true,
    },
  });
}
