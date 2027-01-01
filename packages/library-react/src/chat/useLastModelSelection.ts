import { authService, useChatStore } from "@ngriffin_uk/polychat-library-client";
import type { LastModelSelection } from "@ngriffin_uk/polychat-schemas";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { AUTH_QUERY_KEYS } from "../hooks/useAuth.js";
import { getPickerInstallationId } from "../lib/model-picker.js";

const SYNC_FAILED_MESSAGE = "Last used could not sync. Your model is still selected.";

export function useLastModelSelection() {
  const [installationId] = useState(getPickerInstallationId);
  const userId = useChatStore((state) => state.user?.id);
  const saved = useChatStore((state) => state.userSettings?.last_model_selection);
  const [local, setLocal] = useState<{ userId?: number; selection: LastModelSelection }>();
  const mutation = useMutation({
    scope: { id: `last-model-selection:${userId ?? "anonymous"}` },
    mutationFn: async (selection: LastModelSelection) => {
      if (useChatStore.getState().user?.id !== userId) {
        return;
      }

      if (!(await authService.updateUserSettings({ last_model_selection: selection }))) {
        throw new Error(SYNC_FAILED_MESSAGE);
      }
    },
    onSuccess: (_, selection) => {
      if (useChatStore.getState().user?.id !== userId) {
        return;
      }

      useChatStore.getState().setUserSettings(authService.getUserSettings());
      setLocal((current) => (current?.selection === selection ? undefined : current));
    },
    meta: {
      errorToast: SYNC_FAILED_MESSAGE,
      invalidates: () =>
        useChatStore.getState().user?.id === userId ? [AUTH_QUERY_KEYS.authStatus] : [],
    },
  });
  const { mutate } = mutation;
  const remember = useCallback(
    (selection: LastModelSelection) => {
      const locatedSelection =
        selection.computeSite === "device"
          ? { ...selection, originInstallationId: installationId }
          : selection;

      setLocal({ userId, selection: locatedSelection });
      if (userId) {
        mutate(locatedSelection);
      }
    },
    [mutate, userId, installationId],
  );

  return {
    installationId,
    selection: local?.userId === userId ? (local?.selection ?? saved) : saved,
    remember,
    syncError: mutation.error?.message,
  };
}
