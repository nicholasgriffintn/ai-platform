import { desktopExecutionBackend, deviceModelSource } from "@ngriffin_uk/polychat-library-chat";
import type { ModelConfig } from "@ngriffin_uk/polychat-schemas";
import { useQuery, queryOptions } from "@tanstack/react-query";
import { useMemo } from "react";

import { buildModelRuntimeOptions } from "../lib/model-runtime-options.js";
import { useMachines } from "./useMachines.js";
export { buildModelRuntimeOptions, type ModelRuntimeOption } from "../lib/model-runtime-options.js";

export const MODEL_RUNTIME_OPTIONS_QUERY_KEY = "model-runtime-options";

export const modelRuntimeOptionsQueryOptions = () =>
  queryOptions({
    queryKey: [MODEL_RUNTIME_OPTIONS_QUERY_KEY],
    queryFn: () => desktopExecutionBackend()?.listEndpoints() ?? Promise.resolve([]),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

export function useModelRuntimeOptions(models: ModelConfig) {
  const backend = desktopExecutionBackend();
  const machines = useMachines({ enabled: !backend });
  const runtimeQuery = useQuery({
    ...modelRuntimeOptionsQueryOptions(),
    enabled: Boolean(backend),
  });

  const includeBrowser = !deviceModelSource();
  const options = useMemo(
    () => buildModelRuntimeOptions(models, runtimeQuery.data, machines.data, includeBrowser),
    [models, runtimeQuery.data, machines.data, includeBrowser],
  );

  return { options, refresh: runtimeQuery.refetch };
}
