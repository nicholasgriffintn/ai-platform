import { executeRunnableTool, fetchRunnableTool } from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

import { OUTPUT_QUERY_KEYS } from "../hooks/useOutputs.js";
import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";

export const RUNNABLE_TOOL_QUERY_KEYS = {
  byId: (id: string | null) => ["runnableTool", id],
};

export const runnableToolQueryOptions = (id: string | null) =>
  queryOptions({
    queryKey: RUNNABLE_TOOL_QUERY_KEYS.byId(id),
    queryFn: () => fetchRunnableTool(id as string),
    retry: false,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
  });

export function useRunnableTool(id: string | null) {
  return useQuery({ ...runnableToolQueryOptions(id), enabled: Boolean(id) });
}

export function useExecuteRunnableTool() {
  return useMutation(
    typedMutationOptions({
      mutationFn: ({
        id,
        formData,
        projectId,
      }: {
        id: string;
        formData: Record<string, any>;
        projectId?: string;
      }) => executeRunnableTool(id, formData, projectId),
      meta: {
        invalidates: ({ projectId }) => [
          projectId ? OUTPUT_QUERY_KEYS.listsByProject(projectId) : OUTPUT_QUERY_KEYS.all,
        ],
      },
    }),
  );
}
