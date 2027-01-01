import type { SubscriptionStatus, SubscriptionUpdateResponse } from "@ngriffin_uk/polychat-schemas";

import { nullIfNotFound } from "../errors.js";
import { requestApi } from "../openapi-client.js";

export class SubscriptionService {
  getSubscription(): Promise<SubscriptionStatus | null> {
    return requestApi("get", "/billing/subscription").catch(nullIfNotFound);
  }

  createCheckoutSession(
    planId: string,
    successUrl: string,
    cancelUrl: string,
  ): Promise<{ url: string }> {
    return requestApi("post", "/billing/checkout_sessions", {
      body: { plan_id: planId, success_url: successUrl, cancel_url: cancelUrl },
    });
  }

  cancelSubscription(): Promise<SubscriptionUpdateResponse> {
    return this.setCancelAtPeriodEnd(true);
  }

  reactivateSubscription(): Promise<SubscriptionUpdateResponse> {
    return this.setCancelAtPeriodEnd(false);
  }

  private setCancelAtPeriodEnd(cancelAtPeriodEnd: boolean): Promise<SubscriptionUpdateResponse> {
    return requestApi("patch", "/billing/subscription", {
      body: { cancel_at_period_end: cancelAtPeriodEnd },
    });
  }
}
