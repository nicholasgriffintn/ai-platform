import { authService, useChatStore } from "@ngriffin_uk/polychat-library-client";
import type { UserSettings } from "@ngriffin_uk/polychat-schemas/user-profile";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { useShallow } from "zustand/react/shallow";

import { MODELS_QUERY_KEY } from "../chat/useModels.js";
import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { useUsageStore } from "../state/usageStore.js";

export const AUTH_QUERY_KEYS = {
  authStatus: ["auth", "status"],
};

export const authStatusQueryOptions = () =>
  queryOptions({
    queryKey: AUTH_QUERY_KEYS.authStatus,
    queryFn: async ({ client }) => {
      const store = useChatStore.getState();
      const isAuth = await authService.checkAuthStatus();
      const authenticatedUser = authService.getUser();

      if (isAuth) {
        store.setAuthenticatedUserConfiguration({
          hasApiKey: store.hasApiKey,
          user: authenticatedUser,
          userSettings: authService.getUserSettings(),
        });
        void authService.getToken().then((token) => store.setHasApiKey(Boolean(token)));
      } else {
        store.clearAuthenticatedUserConfiguration();
      }

      if (store.isAuthenticated !== isAuth || store.user?.id !== authenticatedUser?.id) {
        useUsageStore.getState().setUsageLimits(null);
        void client.invalidateQueries({ queryKey: [MODELS_QUERY_KEY] });
      }

      store.setIsAuthenticationLoading(false);

      return isAuth;
    },
    staleTime: 1000 * 60 * 5,
  });

export function useAuthStatus() {
  const {
    isAuthenticated,
    isAuthenticationLoading,
    user,
    userSettings,
    setIsAuthenticationLoading,
    setUserSettings,
    clearAuthenticatedUserConfiguration,
  } = useChatStore(
    useShallow((state) => ({
      isAuthenticated: state.isAuthenticated,
      isAuthenticationLoading: state.isAuthenticationLoading,
      user: state.user,
      userSettings: state.userSettings,
      setIsAuthenticationLoading: state.setIsAuthenticationLoading,
      setUserSettings: state.setUserSettings,
      clearAuthenticatedUserConfiguration: state.clearAuthenticatedUserConfiguration,
    })),
  );
  const queryClient = useQueryClient();

  const authStatusQuery = useQuery(authStatusQueryOptions());

  const loginWithGithub = () => {
    setIsAuthenticationLoading(true);
    authService.initiateGithubLogin();
  };

  const logoutMutation = useMutation(
    typedMutationOptions({
      mutationFn: async () => {
        setIsAuthenticationLoading(true);
        const success = await authService.logout();

        if (success) {
          clearAuthenticatedUserConfiguration();
          setIsAuthenticationLoading(false);
          useUsageStore.getState().setUsageLimits(null);

          return true;
        }

        return false;
      },
      onSuccess: (didLogout) => {
        if (didLogout) {
          queryClient.clear();
        }
      },
      meta: { invalidates: (_input, didLogout) => (didLogout ? [] : [AUTH_QUERY_KEYS.authStatus]) },
    }),
  );

  const updateUserSettingsMutation = useMutation({
    mutationFn: async (settings: Partial<UserSettings>) => {
      const didUpdate = await authService.updateUserSettings(settings);

      if (!didUpdate) {
        throw new Error("Failed to update user settings");
      }

      return true;
    },
    onSuccess: async () => {
      setUserSettings(authService.getUserSettings());
    },
    meta: { invalidates: [AUTH_QUERY_KEYS.authStatus], awaitInvalidation: true },
  });

  return {
    isAuthenticated,
    isLoading: isAuthenticationLoading || authStatusQuery.isLoading,
    refreshAuthStatus: authStatusQuery.refetch,
    user,
    userSettings,
    loginWithGithub,
    logout: logoutMutation.mutate,
    isLoggingOut: logoutMutation.isPending,
    updateUserSettings: updateUserSettingsMutation.mutateAsync,
    isUpdatingUserSettings: updateUserSettingsMutation.isPending,
  };
}
