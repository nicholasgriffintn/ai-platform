import { createDefinitionRegistry, defineFlag } from "@ngriffin_uk/polychat-ai-experiments";

import { APP_FLAGS, type AppFlagKey, resolveFlagDefault } from "~/config/flags";
import type { IEnv } from "~/types";

function flagDefinitions(env: IEnv, exposure?: "server" | "client") {
  return (Object.entries(APP_FLAGS) as [AppFlagKey, (typeof APP_FLAGS)[AppFlagKey]][])
    .filter(([, flag]) => exposure === undefined || flag.exposure === exposure)
    .map(([key, flag]) =>
      defineFlag({
        key: flag.definition.key,
        description: flag.definition.description,
        defaultValue: resolveFlagDefault(env, key),
        variants: { ...flag.definition.variants },
      }),
    );
}

export function experimentDefinitions(env: IEnv) {
  return createDefinitionRegistry(flagDefinitions(env));
}

export function clientExperimentDefinitions(env: IEnv) {
  return createDefinitionRegistry(flagDefinitions(env, "client"));
}
