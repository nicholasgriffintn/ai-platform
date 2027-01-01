import { apiService } from "@ngriffin_uk/polychat-library-client";
import { useQuery, queryOptions } from "@tanstack/react-query";

export const TOOLS_QUERY_KEY = "tools";

export const toolsQueryOptions = (projectId?: string, workspaceId?: string) =>
  queryOptions({
    queryKey: [TOOLS_QUERY_KEY, { projectId, workspaceId }],
    queryFn: () => apiService.fetchTools(projectId, workspaceId),
    staleTime: 30_000,
    gcTime: 1000 * 60 * 60,
  });

export function useTools({
  enabled = true,
  projectId,
  workspaceId,
}: { enabled?: boolean; projectId?: string; workspaceId?: string } = {}) {
  return useQuery({ ...toolsQueryOptions(projectId, workspaceId), enabled });
}
