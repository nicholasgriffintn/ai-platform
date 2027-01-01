import type { SandboxRunEvent, SandboxServiceStatus } from "@ngriffin_uk/polychat-schemas";

export interface PreviewServiceState {
  port?: number;
  status: SandboxServiceStatus;
}

export function resolvePreviewServiceState(
  events: readonly SandboxRunEvent[],
  serviceName: string,
): PreviewServiceState | null {
  return events
    .filter((event) => event.serviceName === serviceName)
    .reduce<PreviewServiceState | null>(
      (state, event) => ({
        port: event.servicePort ?? state?.port,
        status: event.serviceStatus ?? state?.status ?? "stopped",
      }),
      null,
    );
}
