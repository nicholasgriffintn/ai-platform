import type { ProviderEnv, ProviderUser } from "./env.js";
import type { ProviderHost } from "./host.js";

export interface TrackProviderMetricsOptions<T> {
  provider: string;
  model: string;
  operation: () => Promise<T>;
  settings?: Record<string, unknown>;
  userId?: number;
  completion_id?: string;
  env?: ProviderEnv;
  request?: { env?: ProviderEnv } & Record<string, unknown>;
}

export function trackProviderMetrics<T>(
  host: ProviderHost,
  { operation, ...metrics }: TrackProviderMetricsOptions<T>,
): Promise<T> {
  if (!host.metrics) {
    return operation();
  }

  return host.metrics.trackProviderOperation(
    { ...metrics, env: metrics.env ?? metrics.request?.env },
    operation,
  );
}

export interface TrackCapabilityRequestOptions<T> {
  provider: string;
  model: string;
  env: ProviderEnv;
  user?: Pick<ProviderUser, "id">;
  request: { completion_id?: string; conversationId?: string };
  settings?: Record<string, unknown>;
  operation: () => Promise<T>;
}

export function trackCapabilityRequest<T>(
  host: ProviderHost,
  { env, user, request, ...options }: TrackCapabilityRequestOptions<T>,
): Promise<T> {
  const { completion_id, conversationId } = request;

  return trackProviderMetrics(host, {
    ...options,
    env,
    userId: user?.id,
    completion_id,
    request: { env, completion_id, conversationId },
  });
}
