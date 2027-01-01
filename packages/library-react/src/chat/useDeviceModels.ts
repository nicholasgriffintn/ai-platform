import { deviceModelSource } from "@ngriffin_uk/polychat-library-chat";
import type { ModelConfig } from "@ngriffin_uk/polychat-schemas";
import { useQuery, queryOptions } from "@tanstack/react-query";

export const DEVICE_MODELS_QUERY_KEY = "device-models";

export const deviceModelsQueryOptions = () =>
  queryOptions({
    queryKey: [DEVICE_MODELS_QUERY_KEY],
    queryFn: (): Promise<ModelConfig> => deviceModelSource()?.() ?? Promise.resolve({}),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });

export function useDeviceModels() {
  return useQuery({ ...deviceModelsQueryOptions(), enabled: Boolean(deviceModelSource()) });
}
