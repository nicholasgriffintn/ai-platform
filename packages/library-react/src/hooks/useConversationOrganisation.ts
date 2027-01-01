import {
  CHATS_QUERY_KEY,
  createNotebook,
  deleteNotebook,
  getConversationOrganisation,
  moveConversationToGroup,
  updateConversationOrganisation,
} from "@ngriffin_uk/polychat-library-client";
import type {
  ConversationGroup,
  ConversationGroupScope,
  UpdateConversationOrganisation,
} from "@ngriffin_uk/polychat-schemas";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { TEAMMATE_ROSTER_QUERY_KEY } from "../lib/teammates/roster.js";
import { NOTEBOOKS_QUERY_KEY } from "./useNotebooks.js";
import { projectQueryKey } from "./useWorkspaces.js";

const organisationQueryKey = (conversationId: string) => [
  "conversation-organisation",
  conversationId,
];

export const conversationOrganisationQueryOptions = (conversationId: string | null) =>
  queryOptions({
    queryKey: organisationQueryKey(conversationId ?? ""),
    queryFn: () => getConversationOrganisation(conversationId ?? ""),
  });

export function useConversationOrganisation(conversationId: string | null, projectId?: string) {
  const queryClient = useQueryClient();
  const organisationQuery = conversationOrganisationQueryOptions(conversationId);
  const query = useQuery({ ...organisationQuery, enabled: Boolean(conversationId) });

  const meta = {
    invalidates: [
      [CHATS_QUERY_KEY],
      ["global-search"],
      ["work-attention"],
      TEAMMATE_ROSTER_QUERY_KEY,
      [NOTEBOOKS_QUERY_KEY],
      ...(projectId ? [projectQueryKey(projectId)] : []),
    ],
    awaitInvalidation: true,
  };

  const update = useMutation({
    mutationFn: async (change: Omit<UpdateConversationOrganisation, "expectedRevision">) => {
      if (!conversationId) {
        throw new Error("Conversation organisation is unavailable");
      }

      const current = await queryClient.ensureQueryData(organisationQuery);

      return updateConversationOrganisation(conversationId, {
        ...change,
        expectedRevision: current.revision,
      });
    },
    onSuccess: (organisation) => {
      queryClient.setQueryData(organisationQueryKey(organisation.conversationId), organisation);
    },
    meta,
  });

  const move = useMutation({
    mutationFn: (groupId: string | null) => {
      if (!conversationId) {
        throw new Error("Conversation organisation is unavailable");
      }

      return moveConversationToGroup(conversationId, groupId);
    },
    onSuccess: (organisation) => {
      queryClient.setQueryData(organisationQueryKey(organisation.conversationId), organisation);
    },
    meta,
  });

  const createGroup = useMutation({
    mutationFn: ({ name, scope }: { name: string; scope: ConversationGroupScope }) =>
      createNotebook({ name, scope }),
    onSuccess: async () => {
      await query.refetch();
    },
    meta,
  });

  const deleteGroup = useMutation({
    mutationFn: (group: ConversationGroup) => deleteNotebook(group.id),
    onSuccess: async () => {
      await query.refetch();
    },
    meta,
  });

  return {
    query,
    update,
    move,
    createGroup,
    deleteGroup,
    isSaving: update.isPending || move.isPending || createGroup.isPending || deleteGroup.isPending,
  };
}
