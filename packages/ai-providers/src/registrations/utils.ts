import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderEnv, ProviderUser } from "../env.js";

export function ensureEnv<TEnv extends ProviderEnv>(context: { env?: TEnv }): TEnv {
  if (!context.env) {
    throw new AssistantError(
      "Provider resolution requires an env context",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return context.env;
}

export function ensureUser<TUser extends ProviderUser>(context: { user?: TUser }): TUser;
export function ensureUser<TUser extends ProviderUser>(
  context: { user?: TUser },
  options: { optional?: boolean },
): TUser | undefined;
export function ensureUser<TUser extends ProviderUser>(
  context: { user?: TUser },
  options?: { optional?: boolean },
): TUser | undefined {
  if (!context.user && !options?.optional) {
    throw new AssistantError(
      "Provider resolution requires a user context",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return context.user;
}

export function ensureConfig<TConfig = Record<string, unknown>>(
  context: { config?: unknown },
  message?: string,
): TConfig {
  if (!context.config) {
    throw new AssistantError(
      message || "Provider resolution requires configuration",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return context.config as TConfig;
}
