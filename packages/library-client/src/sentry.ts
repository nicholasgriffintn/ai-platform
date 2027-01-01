import type { ClientAnalyticsApp } from "@ngriffin_uk/polychat-schemas/analytics";
import { ERROR_REPORTING_DATA_COLLECTION } from "@ngriffin_uk/polychat-utility-core";
import type { ExhaustiveDataCollection } from "@sentry/browser";
import * as Sentry from "@sentry/browser";

import { getAnalyticsSessionId } from "./analytics.js";
import { API_BASE_URL, BUILD_MODE, SENTRY_DSN } from "./constants.js";

export function initSentry({ app, release }: { app: ClientAnalyticsApp; release: string }): void {
  if (!SENTRY_DSN) {
    return;
  }

  Sentry.init({
    dsn: SENTRY_DSN,
    environment: BUILD_MODE,
    release,
    dataCollection: ERROR_REPORTING_DATA_COLLECTION satisfies ExhaustiveDataCollection,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.1,
    tracePropagationTargets: [API_BASE_URL],
  });

  Sentry.setTag("app", app);
  Sentry.setTag("session_id", getAnalyticsSessionId());
}

export function captureClientError(error: unknown): void {
  Sentry.captureException(error);
}
