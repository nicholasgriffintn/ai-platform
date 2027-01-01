import type { EvaluationContext, FlagProvider } from "@ngriffin_uk/polychat-library-flags";

import { APP_FLAGS, type AppFlagKey, resolveFlagDefault } from "~/config/flags";
import type { IEnv } from "~/types";

import { createFlagProvider } from "./provider";

const SERVER_CONTEXT: EvaluationContext = { targetingKey: "server" };

const providerCache = new WeakMap<IEnv, FlagProvider>();

function providerFor(env: IEnv): FlagProvider {
  let provider = providerCache.get(env);

  if (!provider) {
    provider = createFlagProvider(env);
    providerCache.set(env, provider);
  }

  return provider;
}

export async function evaluateFlag(
  env: IEnv,
  key: AppFlagKey,
  context: EvaluationContext = SERVER_CONTEXT,
): Promise<boolean> {
  const flag = APP_FLAGS[key];
  const details = await providerFor(env).resolve(
    flag.definition.key,
    resolveFlagDefault(env, key),
    context,
  );

  return details.value;
}
