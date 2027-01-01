import { apiService } from "@ngriffin_uk/polychat-library-client";
import type {
  PolyAgenda,
  TeammateAutonomyLevel,
  TeammateContext,
} from "@ngriffin_uk/polychat-schemas";
import { readLocalTimeZone } from "@ngriffin_uk/polychat-utility-core";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { liveOrPoll } from "../sync/live-or-poll.js";
import { CORRECTIONS_QUERY_KEY } from "./useCorrections.js";

export const POLY_AGENDA_QUERY_KEY = ["poly-agenda"] as const;

const AGENDA_POLL_MS = 30_000;

export const polyAgendaQueryOptions = () =>
  queryOptions({ queryKey: POLY_AGENDA_QUERY_KEY, queryFn: () => apiService.readPolyAgenda() });

export function usePolyAgenda(enabled: boolean) {
  return useQuery({
    ...polyAgendaQueryOptions(),
    enabled,
    refetchInterval: (query) => liveOrPoll(query, AGENDA_POLL_MS, "delegation.changed"),
  });
}

export function useDisagreeWithPolyHandoff() {
  return useMutation({
    mutationFn: (handoffId: string) => apiService.disagreeWithPolyHandoff(handoffId),
    meta: {
      errorToast: "Poly could not take that on board",
      invalidates: [POLY_AGENDA_QUERY_KEY, CORRECTIONS_QUERY_KEY],
      awaitInvalidation: true,
    },
  });
}

export function useSetPolyAutonomy(agenda: PolyAgenda | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (autonomyLevel: TeammateAutonomyLevel) => {
      if (!agenda) {
        throw new Error("Poly is not open yet");
      }

      return apiService.updateTeammateContextAutonomy(agenda.context_id, autonomyLevel);
    },
    onSuccess: (context) => {
      queryClient.setQueryData<PolyAgenda>(POLY_AGENDA_QUERY_KEY, (current) =>
        current && context.autonomyLevel
          ? { ...current, autonomy_level: context.autonomyLevel }
          : current,
      );
    },
    meta: { errorToast: "Poly could not change how much it does alone" },
  });
}

function applyContextToAgenda(current: PolyAgenda | undefined, context: TeammateContext) {
  return current
    ? {
        ...current,
        paused_until:
          context.pausedUntil && Date.parse(context.pausedUntil) > Date.now()
            ? context.pausedUntil
            : null,
      }
    : current;
}

export function useSetPolyPause(agenda: PolyAgenda | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (pausedUntil: string | null) => {
      if (!agenda) {
        throw new Error("Poly is not open yet");
      }

      return apiService.updateTeammateContextPause(agenda.context_id, pausedUntil);
    },
    onSuccess: (context) => {
      queryClient.setQueryData<PolyAgenda>(POLY_AGENDA_QUERY_KEY, (current) =>
        applyContextToAgenda(current, context),
      );
    },
    meta: { errorToast: "Poly could not change its pause" },
  });
}

export function useSetPolyLookAround() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean) =>
      apiService.setPolyLookAround({
        enabled,
        timezone: readLocalTimeZone(),
      }),
    onSuccess: (lookAround) => {
      queryClient.setQueryData<PolyAgenda>(POLY_AGENDA_QUERY_KEY, (current) =>
        current ? { ...current, look_around: lookAround } : current,
      );
    },
    meta: { errorToast: "Poly could not change its morning look" },
  });
}

export function usePolyStandingApprovals() {
  const refreshKeys = [POLY_AGENDA_QUERY_KEY];
  const grant = useMutation({
    mutationFn: (interactionId: string) => apiService.grantPolyStandingApproval(interactionId),
    meta: { invalidates: refreshKeys, awaitInvalidation: true },
  });
  const revoke = useMutation({
    mutationFn: (approval: { toolName: string; destination: string }) =>
      apiService.revokePolyStandingApproval(approval.toolName, approval.destination),
    meta: { invalidates: refreshKeys, awaitInvalidation: true },
  });

  return { grant, revoke };
}
