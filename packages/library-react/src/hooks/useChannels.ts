import {
  createChannelBinding,
  deleteChannelBinding,
  issueChannelPairingChallenge,
  listChannelBindings,
  listChannelSenders,
  revokeChannelSender,
} from "@ngriffin_uk/polychat-library-client";
import type { ChannelPairingChallenge } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useLiveOrPoll } from "../sync/live-or-poll.js";
import { useAuthStatus } from "./useAuth.js";

export const channelBindingsQueryOptions = (userId?: number) =>
  queryOptions({ queryKey: ["channel-bindings", userId], queryFn: listChannelBindings });

export const channelSendersQueryOptions = (userId: number | undefined, bindingId: string) =>
  queryOptions({
    queryKey: ["channel-senders", userId, bindingId],
    queryFn: () => listChannelSenders(bindingId),
  });

export function useChannelBindings(projectId?: string) {
  const { user, isAuthenticated } = useAuthStatus();

  const bindingsQuery = channelBindingsQueryOptions(user?.id);
  const bindings = useQuery({ ...bindingsQuery, enabled: isAuthenticated });
  const create = useMutation({
    mutationFn: createChannelBinding,
    meta: { invalidates: [bindingsQuery.queryKey], awaitInvalidation: true },
  });
  const disconnect = useMutation({
    mutationFn: deleteChannelBinding,
    meta: { invalidates: [bindingsQuery.queryKey], awaitInvalidation: true },
  });

  return {
    bindings,
    create,
    disconnect,
    visibleBindings:
      bindings.data?.filter((binding) =>
        projectId
          ? binding.scopeType === "project" && binding.scopeId === projectId
          : binding.scopeType === "personal",
      ) ?? [],
  };
}

export function useChannelSenders(bindingId: string, linking = false) {
  const liveOrPoll = useLiveOrPoll();
  const { user, isAuthenticated } = useAuthStatus();

  const sendersQuery = channelSendersQueryOptions(user?.id, bindingId);
  const senders = useQuery({
    ...sendersQuery,
    enabled: isAuthenticated,
    refetchInterval: (query) =>
      liveOrPoll(query, linking ? 5_000 : false, "channel_senders.changed"),
  });
  const revoke = useMutation({
    mutationFn: (input: { id: string; revision: number }) =>
      revokeChannelSender(bindingId, input.id, input.revision),
    meta: { invalidates: [sendersQuery.queryKey], awaitInvalidation: true },
  });

  return { senders, revoke };
}

export function useChannelPairing(bindingId: string) {
  const [challenge, setChallenge] = useState<ChannelPairingChallenge | null>(null);
  const issue = useMutation({
    mutationFn: () => issueChannelPairingChallenge(bindingId),
    gcTime: 0,
    onSuccess: setChallenge,
  });

  useEffect(() => {
    if (!challenge) {
      return undefined;
    }

    const timer = setTimeout(
      () => setChallenge(null),
      Math.max(0, new Date(challenge.expiresAt).getTime() - Date.now()),
    );

    return () => clearTimeout(timer);
  }, [challenge]);

  return { challenge, issue };
}
