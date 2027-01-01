import {
  authService,
  speechVoicesService,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

import { AUTH_QUERY_KEYS } from "./useAuth.js";

const SPEECH_MODELS_QUERY_KEY = ["speech-models"];

export const speechModelsQueryOptions = () =>
  queryOptions({
    queryKey: SPEECH_MODELS_QUERY_KEY,
    queryFn: speechVoicesService.listModels,
    staleTime: 1000 * 60 * 5,
  });

export function useSpeechModels(enabled: boolean) {
  return useQuery({ ...speechModelsQueryOptions(), enabled });
}

export function useSpeechVoiceLibrary() {
  const setUserSettings = useChatStore((state) => state.setUserSettings);

  const refreshSettings = async () => {
    await authService.checkAuthStatus();
    setUserSettings(authService.getUserSettings());
  };

  const meta = { invalidates: [AUTH_QUERY_KEYS.authStatus], awaitInvalidation: true };

  const createMutation = useMutation({
    mutationFn: speechVoicesService.create,
    onSuccess: refreshSettings,
    meta,
  });
  const deleteMutation = useMutation({
    mutationFn: speechVoicesService.delete,
    onSuccess: refreshSettings,
    meta,
  });

  return {
    createVoice: createMutation.mutateAsync,
    deleteVoice: deleteMutation.mutateAsync,
    isCreatingVoice: createMutation.isPending,
    isDeletingVoice: deleteMutation.isPending,
  };
}
