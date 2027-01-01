import { desktopExecutionBackend, type DesktopBackend } from "@ngriffin_uk/polychat-library-chat";
import { desktopEndpointSchema } from "@ngriffin_uk/polychat-schemas";
import type {
  DesktopEndpoint,
  DesktopEndpointCandidate,
  DesktopRuntimeReadiness,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { DEVICE_MODELS_QUERY_KEY } from "./useDeviceModels.js";

export const RUNTIME_ENDPOINTS_QUERY_KEY = "runtime-endpoints";

export interface RuntimeEndpointConnectionResult {
  ok: boolean;
  readiness: DesktopRuntimeReadiness;
}

function requireDesktopBackend(): DesktopBackend {
  const backend = desktopExecutionBackend();

  if (!backend) {
    throw new Error("Runtime settings are only available in the desktop application.");
  }

  return backend;
}

export function buildDesktopEndpoint(candidate: DesktopEndpointCandidate): {
  endpoint: DesktopEndpoint;
  pairingSecret?: string;
} {
  const pairingSecret = candidate.pairingSecret?.trim() || undefined;
  const parsed = desktopEndpointSchema.safeParse({
    ...candidate,
    pairingSecretStored: Boolean(pairingSecret),
    approvedAt: new Date().toISOString(),
    lastSeenAt: null,
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "The runtime address is not valid.");
  }

  return { endpoint: parsed.data, pairingSecret };
}

const RUNTIME_CHANGE_KEYS = [[RUNTIME_ENDPOINTS_QUERY_KEY], [DEVICE_MODELS_QUERY_KEY]];

export const runtimeEndpointsQueryOptions = () =>
  queryOptions({
    queryKey: [RUNTIME_ENDPOINTS_QUERY_KEY],
    queryFn: () => desktopExecutionBackend()?.listEndpoints() ?? Promise.resolve([]),
    staleTime: 1000 * 60,
    refetchOnWindowFocus: false,
  });

export function useRuntimeEndpoints() {
  const endpointsQuery = useQuery({
    ...runtimeEndpointsQueryOptions(),
    enabled: Boolean(desktopExecutionBackend()),
  });

  const connect = useMutation(
    typedMutationOptions<RuntimeEndpointConnectionResult, Error, DesktopEndpointCandidate>({
      mutationFn: async (candidate) => {
        const { endpoint, pairingSecret } = buildDesktopEndpoint(candidate);
        const readiness = await requireDesktopBackend().probeEndpoint(endpoint, pairingSecret);

        if (readiness.status !== "ready") {
          return { ok: false, readiness };
        }

        await requireDesktopBackend().saveEndpoint(
          { ...endpoint, lastSeenAt: readiness.checkedAt },
          pairingSecret,
        );

        return { ok: true, readiness };
      },
      meta: {
        invalidates: (_candidate, { ok }) => (ok ? RUNTIME_CHANGE_KEYS : []),
        awaitInvalidation: true,
      },
    }),
  );

  const probe = useMutation(
    typedMutationOptions<DesktopRuntimeReadiness, Error, DesktopEndpoint>({
      mutationFn: async (endpoint) => {
        const readiness = await requireDesktopBackend().probeEndpoint(endpoint);

        if (readiness.status === "ready") {
          await requireDesktopBackend().saveEndpoint({
            ...endpoint,
            lastSeenAt: readiness.checkedAt,
          });
        }

        return readiness;
      },
      meta: {
        invalidates: (_endpoint, { status }) => (status === "ready" ? RUNTIME_CHANGE_KEYS : []),
        awaitInvalidation: true,
      },
    }),
  );

  const forget = useMutation<void, Error, string>({
    mutationFn: (endpointId) => requireDesktopBackend().forgetEndpoint(endpointId),
    meta: { invalidates: RUNTIME_CHANGE_KEYS, awaitInvalidation: true },
  });

  return {
    ...endpointsQuery,
    endpoints: endpointsQuery.data ?? [],
    connect,
    probe,
    forget,
  };
}
