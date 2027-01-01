import {
  parseStoredProviderConfiguration,
  serializeStoredProviderConfiguration,
} from "@ngriffin_uk/polychat-ai-providers";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { ProviderSetting } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { KVCache } from "~/infrastructure/cache";
import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import {
  getUserConfigurableProviderMetadata,
  listConfigurableUserProviderIds,
} from "~/infrastructure/providers/userConfigurableProviders";
import { UserSettingsRepository } from "~/modules/user/infrastructure/UserSettingsRepository";

const logger = getLogger({ prefix: "services/user/operations" });

let userCache: KVCache | null = null;

function getUserCache(env: any): KVCache | null {
  if (!env?.CACHE) {
    return null;
  }

  if (!userCache) {
    userCache = new KVCache(env.CACHE);
  }

  return userCache;
}

const ensureRepo = (context: ServiceContext) => {
  context.ensureDatabase();

  return context.repositories.get(UserSettingsRepository);
};

export async function invalidateUserModelCache(
  context: ServiceContext,
  userId: number,
  operation: string,
  providerId?: string,
): Promise<void> {
  const cache = getUserCache(context.env);

  if (!cache) {
    return;
  }

  const invalidated = await cache.clearUserModelCache(userId.toString());

  if (invalidated) {
    return;
  }

  logger.error("Failed to invalidate user model access cache", {
    userId,
    providerId,
    operation,
  });

  throw new AssistantError(
    "The change was saved, but model access could not be refreshed",
    ErrorType.INTERNAL_ERROR,
  );
}

export async function storeProviderApiKey(
  context: ServiceContext,
  providerId: string,
  apiKey: string,
  secretKey?: string,
  configuration?: Record<string, unknown>,
  userId?: number,
): Promise<{ success: boolean; message: string }> {
  const repo = ensureRepo(context);
  const id = userId ?? context.requireUser().id;

  await repo.createUserSettings(id);
  await repo.createUserProviderSettings(id, [providerId]);

  const metadata = getUserConfigurableProviderMetadata(providerId);
  let storedCredential = apiKey;
  let storedSecretKey = secretKey;
  let storedConfiguration = configuration;

  if (metadata.type === "chat" && metadata.configurationFields?.length && configuration) {
    const existing = parseStoredProviderConfiguration(
      (await repo.getProviderApiKey(id, providerId)) ?? "",
    );
    const values: Record<string, string> = {};

    for (const field of metadata.configurationFields) {
      const submitted = configuration[field.key];
      const value = typeof submitted === "string" ? submitted.trim() : "";
      const merged = value || existing?.[field.key] || "";

      if (field.required && !merged) {
        throw new AssistantError(
          `Missing required ${field.label} for ${providerId}`,
          ErrorType.PARAMS_ERROR,
        );
      }

      if (merged) {
        values[field.key] = merged;
      }
    }

    storedCredential = serializeStoredProviderConfiguration(values);
    storedSecretKey = undefined;
    storedConfiguration = undefined;
  }

  await repo.storeProviderApiKey(
    id,
    providerId,
    storedCredential,
    storedSecretKey,
    storedConfiguration,
  );
  await repo.setProviderQuota(id, providerId, null);
  await invalidateUserModelCache(context, id, "store-provider-api-key", providerId);

  return {
    success: true,
    message: "Provider API key stored successfully",
  };
}

export async function deleteProviderApiKey(
  context: ServiceContext,
  providerId: string,
  userId?: number,
): Promise<{ success: boolean; message: string }> {
  const repo = ensureRepo(context);
  const id = userId ?? context.requireUser().id;

  await repo.deleteProviderApiKey(id, providerId);
  await invalidateUserModelCache(context, id, "delete-provider-api-key", providerId);

  return {
    success: true,
    message: "Provider API key deleted successfully",
  };
}

export async function getUserProviderSettings(
  context: ServiceContext,
  userId?: number,
): Promise<ProviderSetting[]> {
  const repo = ensureRepo(context);
  const id = userId ?? context.requireUser().id;

  const settings = await repo.getUserProviderSettings(id);
  const configurableProviderIds = new Set(listConfigurableUserProviderIds());

  return Promise.all(
    settings
      .filter((setting) => configurableProviderIds.has(setting.provider_id))
      .map(async (setting) => {
        const metadata = getUserConfigurableProviderMetadata(setting.provider_id);
        let configurationValues = setting.configurationValues;

        if (
          metadata.type === "chat" &&
          metadata.configurationFields?.length &&
          setting.hasApiKey &&
          !configurationValues
        ) {
          const stored = parseStoredProviderConfiguration(
            (await repo.getProviderApiKey(id, setting.provider_id)) ?? "",
          );

          if (stored) {
            configurationValues = Object.fromEntries(
              metadata.configurationFields
                .filter((field) => field.type === "text")
                .map((field) => [field.key, stored[field.key] ?? ""])
                .filter(([, value]) => value),
            );
          }
        }

        return {
          ...setting,
          type: metadata.type,
          name: metadata.name,
          description: metadata.description,
          configurationFields: metadata.configurationFields,
          configurationValues,
          helpUrl: metadata.helpUrl,
          helpLinkLabel: metadata.helpLinkLabel,
        };
      }),
  );
}

export async function getUserProviderSyncStatus(context: ServiceContext, userId?: number) {
  const repo = ensureRepo(context);
  const id = userId ?? context.requireUser().id;

  return repo.getProviderSyncStatus(id, listConfigurableUserProviderIds());
}

export async function syncUserProviders(
  context: ServiceContext,
  userId?: number,
): Promise<{ success: boolean; message: string }> {
  const repo = ensureRepo(context);
  const id = userId ?? context.requireUser().id;

  await repo.createUserProviderSettings(id, listConfigurableUserProviderIds());
  await invalidateUserModelCache(context, id, "sync-user-providers");

  return {
    success: true,
    message: "Providers synced successfully",
  };
}
