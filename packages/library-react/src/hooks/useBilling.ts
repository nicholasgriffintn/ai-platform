import {
  apiService,
  createBillingPortalSession,
  listPlans,
  setOverageEnabled,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { USAGE_QUERY_KEYS } from "../chat/useUsage.js";
import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";

const PORTAL_AVAILABILITY_KEY = ["stripe", "portal-available"] as const;
const OVERAGE_AVAILABILITY_KEY = ["stripe", "overage-available"] as const;

export const subscriptionQueryOptions = () =>
  queryOptions<any>({ queryKey: ["subscription"], queryFn: () => apiService.getSubscription() });

export function useSubscription() {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);

  return useQuery({ ...subscriptionQueryOptions(), enabled: isAuthenticated });
}

export const plansQueryOptions = () =>
  queryOptions({ queryKey: ["plans"], queryFn: () => listPlans(), staleTime: 10 * 60 * 1000 });

export function usePlans() {
  return useQuery(plansQueryOptions());
}

export const stripeFeatureAvailabilityQueryOptions = (key: readonly string[]) =>
  queryOptions({ queryKey: key, queryFn: () => true, staleTime: Number.POSITIVE_INFINITY });

function useStripeFeatureAvailability(key: readonly string[]) {
  const { data } = useQuery({
    ...stripeFeatureAvailabilityQueryOptions(key),
    enabled: false,
    initialData: true,
  });

  return data;
}

export function useBillingPortalAvailability() {
  return useStripeFeatureAvailability(PORTAL_AVAILABILITY_KEY);
}

export function useOverageAvailability() {
  return useStripeFeatureAvailability(OVERAGE_AVAILABILITY_KEY);
}

export function useOpenBillingPortal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => createBillingPortalSession(window.location.href),
    onSuccess: (session) => {
      if (!session) {
        queryClient.setQueryData(PORTAL_AVAILABILITY_KEY, false);

        return;
      }

      window.location.href = session.url;
    },
  });
}

export function useSetOverage() {
  const queryClient = useQueryClient();

  return useMutation(
    typedMutationOptions({
      mutationFn: (enabled: boolean) => setOverageEnabled(enabled),
      onSuccess: (result) => {
        if (!result) {
          queryClient.setQueryData(OVERAGE_AVAILABILITY_KEY, false);
        }
      },
      meta: { invalidates: (_enabled, result) => (result ? [USAGE_QUERY_KEYS.balance] : []) },
    }),
  );
}

interface CheckoutVars {
  planId: string;
  successUrl: string;
  cancelUrl: string;
}

export function useCreateCheckoutSession() {
  return useMutation<{ url: string }, Error, CheckoutVars>({
    mutationFn: ({ planId, successUrl, cancelUrl }) =>
      apiService.createCheckoutSession(planId, successUrl, cancelUrl),
    onSuccess: (data) => {
      window.location.href = data.url;
    },
  });
}

export function useCancelSubscription() {
  return useMutation<any>({
    mutationFn: () => apiService.cancelSubscription(),
    meta: { invalidates: [["subscription"]] },
  });
}

export function useReactivateSubscription() {
  return useMutation<any>({
    mutationFn: () => apiService.reactivateSubscription(),
    meta: { invalidates: [["subscription"]] },
  });
}
