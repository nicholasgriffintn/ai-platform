import {
  createKnowledgeSync,
  getKnowledgeDocumentState,
  getKnowledgeSettings,
  listKnowledgeDescriptors,
  reprocessKnowledgeDocument,
  setKnowledgeDocumentControls,
  updateKnowledgeSettings,
} from "@ngriffin_uk/polychat-library-client";
import type {
  CreateServiceKnowledgeSync,
  KnowledgeDocumentControls,
  UpdateKnowledgeSettings,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { useLiveOrPoll } from "../sync/live-or-poll.js";
import { SOURCE_QUERY_KEYS } from "./useSources.js";

export const KNOWLEDGE_QUERY_KEYS = {
  document: (sourceId: string) => ["knowledge", "document", sourceId] as const,
  settings: (projectId?: string) => ["knowledge", "settings", projectId ?? "library"] as const,
  descriptors: (provider?: string) => ["knowledge", "descriptors", provider ?? "all"] as const,
};

export const knowledgeDocumentQueryOptions = (sourceId: string | null) =>
  queryOptions({
    queryKey: KNOWLEDGE_QUERY_KEYS.document(sourceId ?? ""),
    queryFn: () => getKnowledgeDocumentState(sourceId ?? ""),
  });

export function useKnowledgeDocument(sourceId: string | null) {
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...knowledgeDocumentQueryOptions(sourceId),
    enabled: Boolean(sourceId),
    refetchInterval: (query) => liveOrPoll(query, 30_000, "knowledge.changed"),
  });
}

export function useKnowledgeDocumentActions(sourceId: string) {
  const settleKeys = [KNOWLEDGE_QUERY_KEYS.document(sourceId), SOURCE_QUERY_KEYS.all];

  return {
    controls: useMutation({
      mutationFn: (controls: KnowledgeDocumentControls) =>
        setKnowledgeDocumentControls(sourceId, controls),
      meta: {
        errorToast: "That change did not stick.",
        invalidates: settleKeys,
        awaitInvalidation: true,
      },
    }),
    reprocess: useMutation({
      mutationFn: () => reprocessKnowledgeDocument(sourceId),
      meta: { invalidates: settleKeys, awaitInvalidation: true },
    }),
  };
}

export const knowledgeSettingsQueryOptions = (projectId?: string) =>
  queryOptions({
    queryKey: KNOWLEDGE_QUERY_KEYS.settings(projectId),
    queryFn: () => getKnowledgeSettings(projectId),
  });

export function useKnowledgeSettings(projectId?: string) {
  return useQuery(knowledgeSettingsQueryOptions(projectId));
}

export function useKnowledgeSettingsUpdate(projectId?: string) {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (input: Omit<UpdateKnowledgeSettings, "project_id">) =>
      updateKnowledgeSettings({ ...input, ...(projectId ? { project_id: projectId } : {}) }),
    onSuccess: (settings) => {
      client.setQueryData(KNOWLEDGE_QUERY_KEYS.settings(projectId), settings);
    },
    meta: { errorToast: "That setting did not stick." },
  });
}

export const knowledgeDescriptorsQueryOptions = (provider?: string) =>
  queryOptions({
    queryKey: KNOWLEDGE_QUERY_KEYS.descriptors(provider),
    queryFn: () => listKnowledgeDescriptors(provider),
    staleTime: 10 * 60 * 1000,
  });

export function useKnowledgeDescriptors(provider?: string) {
  return useQuery(knowledgeDescriptorsQueryOptions(provider));
}

export function useKnowledgeServiceCreate() {
  return useMutation({
    mutationFn: (input: CreateServiceKnowledgeSync) => createKnowledgeSync(input),
    meta: {
      errorToast: "That one would not perch. Check it and try again.",
      invalidates: [["knowledge-syncs"], SOURCE_QUERY_KEYS.all],
      awaitInvalidation: true,
    },
  });
}
