import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "assistant-app",
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat", "nodejs_compat_populate_process_env"],
    entrypoint: "./workers/app.ts",
    workersDev: false,
    previewUrls: false,
    placement: {
      mode: "smart",
    },
    cache: {
      enabled: false,
    },
    observability: {
      enabled: true,
      headSamplingRate: 0.1,
      logs: {
        enabled: true,
        headSamplingRate: 0.1,
        invocationLogs: false,
      },
    },
    assets: {
      notFoundHandling: "single-page-application",
    },
  },
});
