import {
  completeBrowserWebAuthn,
  createBrowserAuthTransport,
  isWebAuthnSupported,
} from "@ngriffin_uk/auth-react";
import { API_BASE_URL, authService, requestApi } from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

export const passkeysQueryOptions = () =>
  queryOptions({
    queryKey: ["passkeys"],
    queryFn: async () => {
      const isAuth = await authService.checkAuthStatus();

      if (!isAuth) {
        return [];
      }

      return requestApi("get", "/auth/webauthn/passkeys");
    },
  });

export const usePasskeys = () => {
  const registerPasskeyMutation = useMutation({
    mutationFn: async () => {
      const result = await completeBrowserWebAuthn(
        createBrowserAuthTransport({ endpoint: `${API_BASE_URL}/auth` }),
        "registration",
      );

      if (result.status !== "authenticated") {
        throw new Error("Passkey registration was not completed.");
      }

      void passkeysQuery.refetch();

      return true;
    },
  });

  const passkeysQuery = useQuery({ ...passkeysQueryOptions(), enabled: false });

  const deletePasskeyMutation = useMutation({
    mutationFn: async (passkeyId: number) => {
      const result = await requestApi("delete", "/auth/webauthn/passkeys/{id}", {
        path: { id: String(passkeyId) },
      });

      if (result.success) {
        void passkeysQuery.refetch();
      }

      return result.success;
    },
  });

  return {
    registerPasskey: registerPasskeyMutation.mutate,
    isRegisteringPasskey: registerPasskeyMutation.isPending,
    registerPasskeyError: registerPasskeyMutation.error,

    passkeys: passkeysQuery.data || [],
    fetchPasskeys: passkeysQuery.refetch,
    isLoadingPasskeys: passkeysQuery.isLoading || passkeysQuery.isFetching,
    passkeysError: passkeysQuery.error,

    deletePasskey: deletePasskeyMutation.mutate,
    isDeletingPasskey: deletePasskeyMutation.isPending,
    deletePasskeyError: deletePasskeyMutation.error,

    isPasskeySupported: isWebAuthnSupported,
  };
};
