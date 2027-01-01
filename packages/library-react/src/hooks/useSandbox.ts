import {
  connectSandboxInstallation,
  deleteSandboxConnection,
  fetchSandboxConnectionRepositories,
  fetchSandboxConnections,
  upsertSandboxConnection,
} from "@ngriffin_uk/polychat-library-client";
import type {
  ConnectSandboxInstallationInput,
  CreateSandboxConnectionInput,
  SandboxConnection,
  SandboxInstallConfig,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQueries, useQuery, queryOptions } from "@tanstack/react-query";

import { useCanAccessProFeatures } from "./useCanAccessProFeatures.js";

export const SANDBOX_QUERY_KEYS = {
  root: ["sandbox"] as const,
  connections: () => [...SANDBOX_QUERY_KEYS.root, "connections"] as const,
  connectionRepositories: (installationId: number) =>
    [...SANDBOX_QUERY_KEYS.root, "connections", installationId, "repositories"] as const,
};

export const sandboxConnectionsQueryOptions = () =>
  queryOptions({
    queryKey: SANDBOX_QUERY_KEYS.connections(),
    queryFn: () => fetchSandboxConnections(),
  });

export const useSandboxConnections = () => {
  const canAccessProFeatures = useCanAccessProFeatures();
  const query = useQuery({
    ...sandboxConnectionsQueryOptions(),
    enabled: canAccessProFeatures,
    select: (page): SandboxConnection[] => page.connections,
  });

  return {
    ...query,
    data: canAccessProFeatures ? query.data : undefined,
    error: canAccessProFeatures ? query.error : null,
    isFetching: canAccessProFeatures ? query.isFetching : false,
    isLoading: canAccessProFeatures ? query.isLoading : false,
  };
};

export const sandboxInstallConfigQueryOptions = () =>
  queryOptions({
    queryKey: SANDBOX_QUERY_KEYS.connections(),
    queryFn: () => fetchSandboxConnections(),
  });

export const useSandboxInstallConfig = () => {
  const canAccessProFeatures = useCanAccessProFeatures();
  const query = useQuery({
    ...sandboxInstallConfigQueryOptions(),
    enabled: canAccessProFeatures,
    select: (page): SandboxInstallConfig => page.installConfig,
  });

  return {
    ...query,
    data: canAccessProFeatures ? query.data : undefined,
    error: canAccessProFeatures ? query.error : null,
    isFetching: canAccessProFeatures ? query.isFetching : false,
    isLoading: canAccessProFeatures ? query.isLoading : false,
  };
};

export const sandboxConnectionRepositoriesQueryOptions = (installationId: number) =>
  queryOptions({
    queryKey: SANDBOX_QUERY_KEYS.connectionRepositories(installationId),
    queryFn: () => fetchSandboxConnectionRepositories(installationId),
    staleTime: 60_000,
  });

export function useSandboxRepositoryOptions(connections: SandboxConnection[]) {
  const canAccessProFeatures = useCanAccessProFeatures();
  const results = useQueries({
    queries: canAccessProFeatures
      ? connections.map((connection) =>
          sandboxConnectionRepositoriesQueryOptions(connection.installationId),
        )
      : [],
  });

  const configuredRepos = new Set<string>();
  const options = new Map<
    string,
    { key: string; repo: string; installationId: number; isConfigured: boolean }
  >();

  connections.forEach((connection) => {
    connection.repositories.forEach((repo) => {
      const normalisedRepo = repo.trim().toLowerCase();

      if (!normalisedRepo) {
        return;
      }

      configuredRepos.add(`${connection.installationId}:${normalisedRepo}`);
      options.set(`${connection.installationId}:${normalisedRepo}`, {
        key: `${connection.installationId}:${normalisedRepo}`,
        repo: normalisedRepo,
        installationId: connection.installationId,
        isConfigured: true,
      });
    });
  });

  results.forEach((result, index) => {
    const connection = connections[index];

    if (!connection || !Array.isArray(result.data)) {
      return;
    }

    result.data.forEach((repo) => {
      const normalisedRepo = repo.trim().toLowerCase();

      if (!normalisedRepo) {
        return;
      }

      const key = `${connection.installationId}:${normalisedRepo}`;

      if (options.has(key)) {
        return;
      }

      options.set(key, {
        key,
        repo: normalisedRepo,
        installationId: connection.installationId,
        isConfigured: configuredRepos.has(key),
      });
    });
  });

  const repositoryError = results.find((result) => result.error)?.error;

  return {
    repoOptions: Array.from(options.values()).sort((a, b) => a.repo.localeCompare(b.repo)),
    isLoading: results.some((result) => result.isLoading),
    error: repositoryError instanceof Error ? repositoryError : undefined,
  };
}

export const useUpsertSandboxConnection = () => {
  return useMutation<void, Error, CreateSandboxConnectionInput>({
    mutationFn: (input) => upsertSandboxConnection(input),
    meta: {
      errorToast: "Failed to save connection",
      invalidates: [SANDBOX_QUERY_KEYS.connections()],
    },
  });
};

export const useDeleteSandboxConnection = () => {
  return useMutation<void, Error, number>({
    mutationFn: (installationId) => deleteSandboxConnection(installationId),
    meta: {
      errorToast: "Failed to delete connection",
      invalidates: [SANDBOX_QUERY_KEYS.connections(), SANDBOX_QUERY_KEYS.root],
    },
  });
};

export const useConnectSandboxInstallation = () => {
  return useMutation<void, Error, ConnectSandboxInstallationInput>({
    mutationFn: (input) => connectSandboxInstallation(input),
    meta: {
      errorToast: "Failed to connect GitHub installation",
      invalidates: [SANDBOX_QUERY_KEYS.connections(), SANDBOX_QUERY_KEYS.root],
    },
  });
};
