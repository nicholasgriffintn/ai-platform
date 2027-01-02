import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import {
  hasUserProviderApiKey,
  resolveProviderApiKey,
  type CredentialAuthority,
  type ResolveProviderApiKeyOptions,
} from "./api-keys.js";
import type { ProviderEnv, ProviderUser } from "./env.js";
import type { ProviderHost } from "./host.js";
import { getProviderPlatformEnvKeys, isProviderPlatformEnabled } from "./platform-credentials.js";
import { parseAwsCredentials, parseStoredProviderConfiguration } from "./utils/helpers.js";

export type HostProviderApiKeyOptions = Omit<ResolveProviderApiKeyOptions, "env" | "keyStore"> & {
  env: ProviderEnv;
};

export function resolveHostProviderApiKey(
  host: ProviderHost,
  options: HostProviderApiKeyOptions,
): Promise<string> {
  return resolveProviderApiKey({ ...options, keyStore: host.keyStore(options.env) });
}

export function hasHostUserProviderApiKey(
  host: ProviderHost,
  options: { env: ProviderEnv; user?: Pick<ProviderUser, "id">; providerName: string },
): Promise<boolean> {
  return hasUserProviderApiKey({
    userId: options.user?.id,
    providerName: options.providerName,
    keyStore: host.keyStore(options.env),
  });
}

export interface ProviderAccess {
  env: ProviderEnv;
  user?: Pick<ProviderUser, "id">;
  credentialAuthority?: CredentialAuthority;
}

export async function isProviderAvailable(
  host: ProviderHost,
  { env, user }: ProviderAccess,
  providerName: string,
): Promise<boolean> {
  return (
    isProviderPlatformEnabled(providerName, { ...env }) ||
    (await hasHostUserProviderApiKey(host, { env, user, providerName }))
  );
}

export function hasConfigurationKeys<TKey extends string>(
  values: object | null,
  keys: readonly TKey[],
): values is Record<TKey, string> {
  const entries = new Map<string, unknown>(Object.entries(values ?? {}));

  return keys.every((key) => {
    const value = entries.get(key);

    return typeof value === "string" && value.trim().length > 0;
  });
}

export async function resolveProviderConfiguration<TKey extends string>(
  host: ProviderHost,
  { env, user, credentialAuthority }: ProviderAccess,
  providerName: string,
  keys: readonly [TKey, ...TKey[]],
): Promise<Record<TKey, string> | null> {
  const userConfigured = await hasHostUserProviderApiKey(host, { env, user, providerName });

  if (!userConfigured && credentialAuthority !== "byok") {
    return hasConfigurationKeys(env, keys) ? env : null;
  }

  const stored = parseStoredProviderConfiguration(
    await resolveHostProviderApiKey(host, {
      env,
      providerName,
      envKeyName: keys[0],
      userId: user?.id,
      credentialAuthority: "byok",
    }),
  );

  if (!hasConfigurationKeys(stored, keys)) {
    throw new AssistantError(
      `Your ${providerName} configuration requires ${keys.join(", ")}. Reconfigure it in your profile.`,
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return stored;
}

export function providerNotConfigured(
  env: ProviderEnv,
  providerName: string,
  keys: readonly string[],
): AssistantError {
  const platform = new Map<string, unknown>(Object.entries(env));

  return new AssistantError(
    keys.some((key) => platform.get(key))
      ? `Platform ${providerName} credentials require ${keys.join(", ")}.`
      : `${providerName} is not configured. Configure it in your profile, or ask the platform operator to enable it.`,
    ErrorType.CONFIGURATION_ERROR,
  );
}

export async function resolveAwsCredentials(
  host: ProviderHost,
  { env, user, credentialAuthority }: ProviderAccess,
  providerName: string,
): Promise<{ accessKey: string; secretKey: string }> {
  const groups = getProviderPlatformEnvKeys(providerName) ?? [];

  if (
    credentialAuthority === "byok" ||
    (await hasHostUserProviderApiKey(host, { env, user, providerName }))
  ) {
    return parseAwsCredentials(
      await resolveHostProviderApiKey(host, {
        env,
        providerName,
        envKeyName: groups[0]?.[0] ?? providerName,
        userId: user?.id,
        credentialAuthority: "byok",
      }),
    );
  }

  const platform = new Map<string, unknown>(Object.entries(env));

  for (const [accessKeyName = "", secretKeyName = ""] of groups) {
    const accessKey = platform.get(accessKeyName);
    const secretKey = platform.get(secretKeyName);

    if (typeof accessKey === "string" && accessKey && typeof secretKey === "string" && secretKey) {
      return { accessKey, secretKey };
    }
  }

  throw providerNotConfigured(env, providerName, groups[0] ?? []);
}
