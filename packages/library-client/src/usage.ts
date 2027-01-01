import {
  workspaceUsageSummaryResponseSchema,
  type Plan,
  type UsageBalanceResponse,
  type UsageEventsResponse,
  type UsageSource,
  type UsageSummaryResponse,
  type WorkspaceUsageSummaryResponse,
} from "@ngriffin_uk/polychat-schemas";

import { nullIfNotFound } from "./errors.js";
import { requestApi } from "./openapi-client.js";

export function getUsageBalance(period?: string): Promise<UsageBalanceResponse> {
  return requestApi("get", "/usage/balance", { query: { period } });
}

export function getUsageSummary(period?: string): Promise<UsageSummaryResponse> {
  return requestApi("get", "/usage/summary", { query: { period } });
}

export function listUsageEvents(options: {
  period?: string;
  after?: string;
  limit?: number;
  source?: UsageSource;
}): Promise<UsageEventsResponse> {
  return requestApi("get", "/usage/events", {
    query: {
      period: options.period,
      after: options.after,
      limit: options.limit || undefined,
      source: options.source,
    },
  });
}

export async function listPlans(): Promise<Plan[]> {
  return (await requestApi("get", "/plans")).data;
}

export function createBillingPortalSession(returnUrl: string): Promise<{ url: string } | null> {
  return requestApi("post", "/billing/portal_sessions", {
    body: { return_url: returnUrl },
  }).catch(nullIfNotFound);
}

export async function setOverageEnabled(enabled: boolean): Promise<{ enabled: boolean } | null> {
  const updated = await requestApi("patch", "/billing/subscription", {
    body: { overage_enabled: enabled },
  }).catch(nullIfNotFound);

  return updated && { enabled: updated.overage_enabled ?? enabled };
}

export async function getWorkspaceUsageSummary(
  workspaceId: string,
  period: string,
): Promise<WorkspaceUsageSummaryResponse> {
  return workspaceUsageSummaryResponseSchema.parse(
    await requestApi("get", "/usage/summary", { query: { period, workspace_id: workspaceId } }),
  );
}
