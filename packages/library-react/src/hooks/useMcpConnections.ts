import {
  createMcpConnection,
  deleteMcpConnection,
  listMcpConnections,
  startMcpOAuthConnection,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

const KEY = ["mcp-connections"] as const;

export const mcpConnectionsQueryOptions = () =>
  queryOptions({ queryKey: KEY, queryFn: listMcpConnections });

export function useMcpConnections(enabled = true) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);

  const refreshKeys = [KEY];

  return {
    query: useQuery({ ...mcpConnectionsQueryOptions(), enabled: enabled && isAuthenticated }),
    create: useMutation({
      mutationFn: createMcpConnection,
      meta: { invalidates: refreshKeys, awaitInvalidation: true },
      gcTime: 0,
    }),
    remove: useMutation({
      mutationFn: deleteMcpConnection,
      meta: { invalidates: refreshKeys, awaitInvalidation: true },
    }),
    startSignIn: useMutation({ mutationFn: startMcpOAuthConnection, gcTime: 0 }),
  };
}
