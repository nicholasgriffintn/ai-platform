import { defineFlag, type FlagDefinition } from "@ngriffin_uk/polychat-ai-experiments";
import type { TaskType } from "@ngriffin_uk/polychat-schemas";
import { readBooleanEnv } from "@ngriffin_uk/polychat-utility-server/env";

import type { IEnv } from "~/types";

export interface AppFlag {
  definition: FlagDefinition<boolean>;
  envKey: keyof IEnv;
  exposure: "server" | "client";
}

export const APP_FLAGS = {
  age_gate: {
    definition: defineFlag({
      key: "age_gate",
      description: "Require age verification before using Polychat",
      defaultValue: true,
      variants: { on: true, off: false },
    }),
    envKey: "AGE_GATE_ENABLED",
    exposure: "server",
  },
  captcha: {
    definition: defineFlag({
      key: "captcha",
      description: "Require captcha verification for anonymous sign-in",
      defaultValue: false,
      variants: { on: true, off: false },
    }),
    envKey: "REQUIRE_CAPTCHA_SECRET_KEY",
    exposure: "server",
  },
  memory_synthesis: {
    definition: defineFlag({
      key: "memory_synthesis",
      description: "Run the nightly memory synthesis task",
      defaultValue: false,
      variants: { on: true, off: false },
    }),
    envKey: "MEMORY_SYNTHESIS_ENABLED",
    exposure: "server",
  },
  training_quality_scoring: {
    definition: defineFlag({
      key: "training_quality_scoring",
      description: "Run the nightly training quality scoring task",
      defaultValue: false,
      variants: { on: true, off: false },
    }),
    envKey: "TRAINING_QUALITY_SCORING_ENABLED",
    exposure: "server",
  },
  discover_background_sync: {
    definition: defineFlag({
      key: "discover_background_sync",
      description:
        "Run Discover background sync (current refresh, feed and research gathers on their schedules)",
      defaultValue: true,
      variants: { on: true, off: false },
    }),
    envKey: "DISCOVER_BACKGROUND_SYNC_ENABLED",
    exposure: "server",
  },
} as const satisfies Record<string, AppFlag>;

export type AppFlagKey = keyof typeof APP_FLAGS;

export const TASK_TYPE_FLAGS: Partial<Record<TaskType, AppFlagKey>> = {
  memory_synthesis: "memory_synthesis",
  training_quality_scoring: "training_quality_scoring",
};

export function resolveFlagDefault(env: IEnv, key: AppFlagKey): boolean {
  const flag = APP_FLAGS[key];

  return readBooleanEnv(env[flag.envKey], flag.definition.defaultValue);
}
