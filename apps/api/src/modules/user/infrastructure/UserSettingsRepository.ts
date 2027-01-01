import { isProviderPlatformEnabled } from "@ngriffin_uk/polychat-ai-providers";
import {
  DEFAULT_GUARDRAILS_ENABLED,
  DEFAULT_GUARDRAILS_PROVIDER,
  lastModelSelectionSchema,
  memoryProviderSchema,
  onboardingSeenSchema,
  parsePetModelOverrides,
  parseResponseStyle,
  parseToolRules,
  savedSpeechVoiceSchema,
  speechExpressivenessSchema,
  systemModelChoicesSchema,
  transcriptionVocabularyTermSchema,
  type ProviderQuotaState,
  type ProviderSetting,
  type SavedSpeechVoice,
  type SystemModelChoices,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  parseJsonArrayColumn,
  parseJsonColumn,
  safeParseJson,
  parseJsonRecord,
} from "@ngriffin_uk/polychat-utility-server/json";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { decodeBase64 } from "hono/utils/encode";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { scopedConfiguration } from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";
import {
  prepareUserSettingsUpdates,
  type StoredUserSettings,
  USER_SETTINGS_DEFAULTS,
  selectUserSettings,
} from "~/infrastructure/database/user-settings";
import {
  createMessagingCredentialEnvelope,
  parseMessagingCredentialEnvelope,
  getMessagingCredentialConfigurationValues,
} from "~/infrastructure/providers/capabilities/messaging/credentials";
import { isMessagingProviderId } from "~/infrastructure/providers/capabilities/messaging/metadata";
import { publishUserEvent } from "~/modules/sync/application/conversation-events";
import { parseProviderQuotaState } from "~/modules/user/domain/provider-quota";
import type { IUserSettings } from "~/types";

type StoredProviderSetting = Omit<
  ProviderSetting,
  "type" | "name" | "description" | "configurationFields"
>;

export class UserSettingsRepository extends BaseRepository {
  private static readonly CREDENTIALS_DELIMITER = "::@@::";
  private static readonly PROVIDER_API_KEY_LABEL = "provider-api-key";
  private static readonly PROVIDER_API_KEY_ENVELOPE_LABEL = "provider-api-key-envelope-key";

  private async getServerEncryptionKey() {
    if (!this.env.PRIVATE_KEY) {
      throw new AssistantError("Server key not configured", ErrorType.CONFIGURATION_ERROR);
    }

    return await crypto.subtle.importKey(
      "raw",
      decodeBase64(this.env.PRIVATE_KEY),
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"],
    );
  }

  private async encryptWithServerKey(data: JsonWebKey): Promise<{
    iv: string;
    data: string;
  }> {
    try {
      const key = await this.getServerEncryptionKey();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encryptedData = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        new TextEncoder().encode(JSON.stringify(data)),
      );

      return {
        iv: bufferToBase64(iv),
        data: bufferToBase64(new Uint8Array(encryptedData)),
      };
    } catch {
      throw new AssistantError("Failed to encrypt data", ErrorType.UNKNOWN_ERROR);
    }
  }

  private async decryptWithServerKey(encryptedData: string): Promise<string> {
    try {
      const key = await this.getServerEncryptionKey();
      const parsedEncryptedData = safeParseJson(encryptedData);

      if (!parsedEncryptedData) {
        throw new AssistantError("Failed to parse encrypted data", ErrorType.INTERNAL_ERROR);
      }

      const { iv, data } = parsedEncryptedData;

      const decryptedData = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: decodeBase64(iv) },
        key,
        decodeBase64(data),
      );

      return new TextDecoder().decode(decryptedData);
    } catch {
      throw new AssistantError("Failed to decrypt data", ErrorType.UNKNOWN_ERROR);
    }
  }

  private async encryptProviderApiKey(keyToEncrypt: string, publicKey: CryptoKey): Promise<string> {
    try {
      const encryptedData = await crypto.subtle.encrypt(
        {
          name: "RSA-OAEP",
          label: new TextEncoder().encode(UserSettingsRepository.PROVIDER_API_KEY_LABEL),
        },
        publicKey,
        new TextEncoder().encode(keyToEncrypt),
      );

      return bufferToBase64(new Uint8Array(encryptedData));
    } catch {
      const dataKey = crypto.getRandomValues(new Uint8Array(32));
      const aesKey = await crypto.subtle.importKey("raw", dataKey, { name: "AES-GCM" }, false, [
        "encrypt",
      ]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encryptedData = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        aesKey,
        new TextEncoder().encode(keyToEncrypt),
      );
      const encryptedKey = await crypto.subtle.encrypt(
        {
          name: "RSA-OAEP",
          label: new TextEncoder().encode(UserSettingsRepository.PROVIDER_API_KEY_ENVELOPE_LABEL),
        },
        publicKey,
        dataKey,
      );

      return JSON.stringify({
        version: 1,
        algorithm: "RSA-OAEP-3072-SHA256+A256GCM",
        encryptedKey: bufferToBase64(new Uint8Array(encryptedKey)),
        iv: bufferToBase64(iv),
        data: bufferToBase64(new Uint8Array(encryptedData)),
      });
    }
  }

  private async decryptProviderApiKey(
    encryptedApiKey: string,
    privateKey: CryptoKey,
  ): Promise<string> {
    const envelope = safeParseJson(encryptedApiKey);

    if (
      envelope &&
      envelope.version === 1 &&
      typeof envelope.encryptedKey === "string" &&
      typeof envelope.iv === "string" &&
      typeof envelope.data === "string"
    ) {
      const dataKey = await crypto.subtle.decrypt(
        {
          name: "RSA-OAEP",
          label: new TextEncoder().encode(UserSettingsRepository.PROVIDER_API_KEY_ENVELOPE_LABEL),
        },
        privateKey,
        decodeBase64(envelope.encryptedKey),
      );
      const aesKey = await crypto.subtle.importKey("raw", dataKey, { name: "AES-GCM" }, false, [
        "decrypt",
      ]);
      const decryptedData = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: decodeBase64(envelope.iv) },
        aesKey,
        decodeBase64(envelope.data),
      );

      return new TextDecoder().decode(decryptedData);
    }

    const decryptedApiKey = await crypto.subtle.decrypt(
      {
        name: "RSA-OAEP",
        label: new TextEncoder().encode(UserSettingsRepository.PROVIDER_API_KEY_LABEL),
      },
      privateKey,
      decodeBase64(encryptedApiKey),
    );

    return new TextDecoder().decode(decryptedApiKey);
  }

  public async createUserSettings(userId: number): Promise<void> {
    try {
      const existing = await this.database
        .select({
          id: scopedConfiguration.id,
          public_key: scopedConfiguration.public_key,
          encrypted_value: scopedConfiguration.encrypted_value,
        })
        .from(scopedConfiguration)
        .where(
          and(eq(scopedConfiguration.kind, "preferences"), eq(scopedConfiguration.user_id, userId)),
        )
        .get();

      if (existing?.public_key && existing.encrypted_value) {
        return;
      }

      if (existing?.public_key || existing?.encrypted_value) {
        throw new AssistantError("User credentials are incomplete", ErrorType.DATABASE_ERROR);
      }

      const keyPair = await crypto.subtle.generateKey(
        {
          name: "RSA-OAEP",
          modulusLength: 3072,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: "SHA-256",
        },
        true,
        ["encrypt", "decrypt"],
      );

      const privateKey = await crypto.subtle.exportKey("jwk", keyPair.privateKey);
      const encryptedPrivateKey = await this.encryptWithServerKey(privateKey);
      const encryptedPrivateKeyString = JSON.stringify(encryptedPrivateKey);

      const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
      const publicKeyString = JSON.stringify(publicKey);

      const payload = JSON.stringify({
        ...USER_SETTINGS_DEFAULTS,
        guardrails_enabled: DEFAULT_GUARDRAILS_ENABLED ? 1 : 0,
        guardrails_provider: DEFAULT_GUARDRAILS_PROVIDER,
      });

      await this.database.batch([
        this.database
          .run(sql`INSERT INTO scoped_configuration (kind, id, user_id, payload, public_key, encrypted_value)
           SELECT 'preferences', ${generateId()}, ${userId}, ${payload}, ${publicKeyString}, ${encryptedPrivateKeyString}
           WHERE NOT EXISTS (SELECT 1 FROM scoped_configuration WHERE kind = 'preferences' AND user_id = ${userId})`),
        this.database
          .update(scopedConfiguration)
          .set({ public_key: publicKeyString, encrypted_value: encryptedPrivateKeyString })
          .where(
            and(
              eq(scopedConfiguration.kind, "preferences"),
              eq(scopedConfiguration.user_id, userId),
              isNull(scopedConfiguration.public_key),
              isNull(scopedConfiguration.encrypted_value),
            ),
          ),
      ]);
    } catch {
      throw new AssistantError("Failed to create user settings", ErrorType.UNKNOWN_ERROR);
    }
  }

  public async updateUserSettings(
    userId: number,
    settings: Record<string, unknown>,
  ): Promise<void> {
    const updates = prepareUserSettingsUpdates(settings);

    if (Object.keys(updates).length > 0) {
      await this.patchPreferences(userId, updates);
    }
  }

  public async replaceSpeechVoices(userId: number, voices: SavedSpeechVoice[]): Promise<void> {
    await this.patchPreferences(userId, { speech_voices: voices });
  }

  public async getSystemModelChoices(
    userId: number,
  ): Promise<{ choices: SystemModelChoices; updatedAt: string | null }> {
    const result = await this.database
      .select({
        system_models: sql<
          string | null
        >`json_extract(${scopedConfiguration.payload}, '$.system_models')`,
        updated_at: scopedConfiguration.updated_at,
      })
      .from(scopedConfiguration)
      .where(
        and(eq(scopedConfiguration.kind, "preferences"), eq(scopedConfiguration.user_id, userId)),
      )
      .get();
    const parsed = systemModelChoicesSchema.safeParse(
      result?.system_models ? safeParseJson(result.system_models) : {},
    );

    return { choices: parsed.success ? parsed.data : {}, updatedAt: result?.updated_at ?? null };
  }

  public async replaceSystemModelChoices(
    userId: number,
    choices: SystemModelChoices,
  ): Promise<void> {
    await this.patchPreferences(userId, { system_models: choices });
    publishUserEvent({ env: this.env }, userId, "attention.changed", { action: "models" });
  }

  private async patchPreferences(userId: number, values: Record<string, unknown>): Promise<void> {
    const assignments = Object.entries(values).map(
      ([key, value]) => sql`${`$.${key}`}, json(${JSON.stringify(value)})`,
    );

    await this.database.batch([
      this.database.run(sql`INSERT INTO scoped_configuration (kind, id, user_id, payload)
         SELECT 'preferences', ${generateId()}, ${userId}, ${JSON.stringify(USER_SETTINGS_DEFAULTS)}
         WHERE NOT EXISTS (SELECT 1 FROM scoped_configuration WHERE kind = 'preferences' AND user_id = ${userId})`),
      this.database
        .update(scopedConfiguration)
        .set({
          payload: sql`json_set(${scopedConfiguration.payload}, ${sql.join(assignments, sql`, `)})`,
        })
        .where(
          and(eq(scopedConfiguration.kind, "preferences"), eq(scopedConfiguration.user_id, userId)),
        ),
    ]);
  }

  public async getUserSettings(userId: number): Promise<IUserSettings | null> {
    const result = await this.database.get<StoredUserSettings | undefined>(
      selectUserSettings(userId),
    );

    if (!result) {
      return null;
    }

    const lastModelSelection = lastModelSelectionSchema.safeParse(
      typeof result.last_model_selection === "string"
        ? safeParseJson(result.last_model_selection)
        : result.last_model_selection,
    );
    const onboardingSeen = onboardingSeenSchema.safeParse(
      typeof result.onboarding_seen === "string"
        ? safeParseJson(result.onboarding_seen)
        : result.onboarding_seen,
    );
    const speechExpressiveness = speechExpressivenessSchema.safeParse(result.speech_expressiveness);
    const memoryProvider = memoryProviderSchema.safeParse(result.memory_provider);

    return {
      ...result,
      tracking_enabled: Boolean(result.tracking_enabled),
      advertise_machines: result.advertise_machines !== 0,
      share_machines_with_work: result.share_machines_with_work === 1,
      guardrails_enabled: Boolean(result.guardrails_enabled),
      memories_save_enabled: Boolean(result.memories_save_enabled),
      memories_chat_history_enabled: Boolean(result.memories_chat_history_enabled),
      temporary_chats_default: Boolean(result.temporary_chats_default),
      web_search_enabled: result.web_search_enabled !== 0,
      source_search_enabled: result.source_search_enabled !== 0,
      pet_travel_enabled: Boolean(result.pet_travel_enabled),
      pet_animation_enabled: Boolean(result.pet_animation_enabled),
      pet_model_overrides: parsePetModelOverrides(
        typeof result.pet_model_overrides === "string"
          ? safeParseJson(result.pet_model_overrides)
          : result.pet_model_overrides,
      ),
      response_style: parseResponseStyle(result.response_style),
      transcription_vocabulary:
        parseJsonArrayColumn(result.transcription_vocabulary, transcriptionVocabularyTermSchema) ??
        [],
      memory_provider: memoryProvider.success ? memoryProvider.data : "documents",
      speech_expressiveness: speechExpressiveness.success ? speechExpressiveness.data : null,
      speech_voices: parseJsonArrayColumn(result.speech_voices, savedSpeechVoiceSchema) ?? [],
      tool_rules: parseToolRules(result.tool_rules),
      onboarding_seen: onboardingSeen.success ? onboardingSeen.data : [],
      last_model_selection: lastModelSelection.success ? lastModelSelection.data : null,
    };
  }

  public async storeProviderApiKey(
    userId: number,
    providerId: string,
    apiKey: string,
    secretKey?: string,
    configuration?: Record<string, unknown>,
  ): Promise<void> {
    if (!this.env.DB) {
      throw new AssistantError("Database is not configured", ErrorType.CONFIGURATION_ERROR);
    }

    if (!userId || !providerId || (!apiKey && !isMessagingProviderId(providerId))) {
      throw new AssistantError("Missing required parameters", ErrorType.PARAMS_ERROR);
    }

    try {
      const existingProviderSettings = await this.database
        .select({ id: scopedConfiguration.id, api_key: scopedConfiguration.encrypted_value })
        .from(scopedConfiguration)
        .where(
          and(
            eq(scopedConfiguration.kind, "provider"),
            eq(scopedConfiguration.user_id, userId),
            eq(scopedConfiguration.target_id, providerId),
          ),
        )
        .get();

      if (!existingProviderSettings) {
        throw new AssistantError("Provider settings not found", ErrorType.PARAMS_ERROR);
      }

      const result = await this.database
        .select({ public_key: requiredColumn(scopedConfiguration.public_key) })
        .from(scopedConfiguration)
        .where(
          and(eq(scopedConfiguration.kind, "preferences"), eq(scopedConfiguration.user_id, userId)),
        )
        .get();

      if (!result?.public_key) {
        throw new AssistantError("User settings not found", ErrorType.NOT_FOUND);
      }

      const publicKeyJwk = safeParseJson(result.public_key);

      if (!publicKeyJwk) {
        throw new AssistantError("Failed to parse public key", ErrorType.INTERNAL_ERROR);
      }

      const publicKey = await crypto.subtle.importKey(
        "jwk",
        publicKeyJwk,
        {
          name: "RSA-OAEP",
          hash: "SHA-256",
        },
        false,
        ["encrypt"],
      );

      let keyToEncrypt = secretKey
        ? `${apiKey}${UserSettingsRepository.CREDENTIALS_DELIMITER}${secretKey}`
        : apiKey;

      if (isMessagingProviderId(providerId)) {
        const existingCredentials = existingProviderSettings.api_key
          ? parseMessagingCredentialEnvelope({
              providerId,
              value:
                (await this.decryptStoredProviderApiKey(userId, {
                  id: existingProviderSettings.id,
                  target_id: providerId,
                })) ?? "",
            }).credentials
          : null;

        keyToEncrypt = JSON.stringify(
          createMessagingCredentialEnvelope({
            providerId,
            apiKey,
            secretKey,
            configuration,
            existingCredentials,
          }),
        );
      }

      const encryptedApiKey = await this.encryptProviderApiKey(keyToEncrypt, publicKey);

      await this.database
        .update(scopedConfiguration)
        .set({ encrypted_value: encryptedApiKey, enabled: true })
        .where(
          and(
            eq(scopedConfiguration.kind, "provider"),
            eq(scopedConfiguration.user_id, userId),
            eq(scopedConfiguration.id, existingProviderSettings.id),
          ),
        );
    } catch (error) {
      if (error instanceof AssistantError) {
        throw error;
      }

      throw new AssistantError("Failed to store provider API key", ErrorType.UNKNOWN_ERROR);
    }
  }

  private async getProviderDecryptionKey(userId: number): Promise<CryptoKey> {
    if (!this.env.DB) {
      throw new AssistantError("Database is not configured", ErrorType.CONFIGURATION_ERROR);
    }

    if (!userId) {
      throw new AssistantError("Missing required parameters", ErrorType.PARAMS_ERROR);
    }

    const userSettings = await this.database
      .select({ private_key: requiredColumn(scopedConfiguration.encrypted_value) })
      .from(scopedConfiguration)
      .where(
        and(eq(scopedConfiguration.kind, "preferences"), eq(scopedConfiguration.user_id, userId)),
      )
      .get();

    if (!userSettings?.private_key) {
      throw new AssistantError("User settings not found", ErrorType.NOT_FOUND);
    }

    const decryptedPrivateKeyString = await this.decryptWithServerKey(userSettings.private_key);
    const privateKeyJwk = safeParseJson(decryptedPrivateKeyString);

    if (!privateKeyJwk) {
      throw new AssistantError("Failed to parse private key", ErrorType.INTERNAL_ERROR);
    }

    return crypto.subtle.importKey(
      "jwk",
      privateKeyJwk,
      {
        name: "RSA-OAEP",
        hash: "SHA-256",
      },
      true,
      ["decrypt"],
    );
  }

  private async decryptStoredProviderApiKey(
    userId: number,
    provider: { id?: string; target_id: string },
  ): Promise<string | null> {
    const privateKey = await this.getProviderDecryptionKey(userId);

    const result = await this.database
      .select({ api_key: scopedConfiguration.encrypted_value })
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "provider"),
          eq(scopedConfiguration.user_id, userId),
          eq(scopedConfiguration.target_id, provider.target_id),
          provider.id ? eq(scopedConfiguration.id, provider.id) : undefined,
        ),
      )
      .get();

    if (!result?.api_key) {
      return null;
    }

    return this.decryptProviderApiKey(result.api_key, privateKey);
  }

  public async getProviderApiKey(userId: number, providerId: string): Promise<string | null> {
    if (!this.env.DB) {
      throw new AssistantError("Database is not configured", ErrorType.CONFIGURATION_ERROR);
    }

    if (!userId || !providerId) {
      throw new AssistantError("Missing required parameters", ErrorType.PARAMS_ERROR);
    }

    try {
      return await this.decryptStoredProviderApiKey(userId, { target_id: providerId });
    } catch (error) {
      if (error instanceof AssistantError) {
        throw error;
      }

      throw new AssistantError("Failed to retrieve provider API key", ErrorType.UNKNOWN_ERROR);
    }
  }

  public async getProviderApiKeyForSettings(params: {
    userId: number;
    providerId: string;
    providerSettingsId: string;
  }): Promise<string | null> {
    if (!this.env.DB) {
      throw new AssistantError("Database is not configured", ErrorType.CONFIGURATION_ERROR);
    }

    if (!params.userId || !params.providerId || !params.providerSettingsId) {
      throw new AssistantError("Missing required parameters", ErrorType.PARAMS_ERROR);
    }

    try {
      return await this.decryptStoredProviderApiKey(params.userId, {
        id: params.providerSettingsId,
        target_id: params.providerId,
      });
    } catch (error) {
      if (error instanceof AssistantError) {
        throw error;
      }

      throw new AssistantError("Failed to retrieve provider API key", ErrorType.UNKNOWN_ERROR);
    }
  }

  public async deleteProviderApiKey(userId: number, providerId: string): Promise<void> {
    if (!this.env.DB) {
      throw new AssistantError("Database is not configured", ErrorType.CONFIGURATION_ERROR);
    }

    if (!userId || !providerId) {
      throw new AssistantError("Missing required parameters", ErrorType.PARAMS_ERROR);
    }

    await this.database
      .update(scopedConfiguration)
      .set({ encrypted_value: null, enabled: false })
      .where(
        and(
          eq(scopedConfiguration.kind, "provider"),
          eq(scopedConfiguration.user_id, userId),
          eq(scopedConfiguration.target_id, providerId),
        ),
      );
  }

  public async createUserProviderSettings(
    userId: number,
    configurableProviderIds: readonly string[],
  ): Promise<void> {
    const providers = configurableProviderIds;

    const existingRows = await this.database
      .select({ provider_id: requiredColumn(scopedConfiguration.target_id) })
      .from(scopedConfiguration)
      .where(
        and(eq(scopedConfiguration.kind, "provider"), eq(scopedConfiguration.user_id, userId)),
      );
    const existingProviders = new Set(
      (Array.isArray(existingRows) ? existingRows : []).map((row) => row.provider_id),
    );

    const inserts = providers
      .filter((provider) => !existingProviders.has(provider))
      .map((provider) =>
        this.database.insert(scopedConfiguration).values({
          kind: "provider",
          id: generateId(),
          user_id: userId,
          target_id: provider,
          enabled: isProviderPlatformEnabled(provider, this.env),
        }),
      );

    await this.executeStatements(inserts);
  }

  public async getUserProviderSettings(userId: number): Promise<StoredProviderSetting[]> {
    const providers = await this.database
      .select({
        id: scopedConfiguration.id,
        provider_id: requiredColumn(scopedConfiguration.target_id),
        enabled: scopedConfiguration.enabled,
        api_key: scopedConfiguration.encrypted_value,
        payload: scopedConfiguration.payload,
      })
      .from(scopedConfiguration)
      .where(
        and(eq(scopedConfiguration.kind, "provider"), eq(scopedConfiguration.user_id, userId)),
      );

    return Promise.all(
      providers.map(async (provider) => {
        let configurationValues: Record<string, string> | undefined;

        if (provider.api_key && isMessagingProviderId(provider.provider_id)) {
          const decryptedValue = await this.decryptStoredProviderApiKey(userId, {
            id: provider.id,
            target_id: provider.provider_id,
          });

          if (decryptedValue) {
            configurationValues = getMessagingCredentialConfigurationValues(
              parseMessagingCredentialEnvelope({
                providerId: provider.provider_id,
                value: decryptedValue,
              }).credentials,
            );
          }
        }

        return {
          id: provider.id,
          provider_id: provider.provider_id,
          configurationValues,
          webhookUrl:
            isMessagingProviderId(provider.provider_id) && this.env.API_BASE_URL
              ? `${this.env.API_BASE_URL.replace(/\/$/, "")}/webhooks/sms/${
                  provider.provider_id
                }/${provider.id}`
              : undefined,
          enabled: provider.enabled === true,
          hasApiKey: Boolean(provider.api_key),
          quota: parseProviderQuotaState(parseJsonRecord(provider.payload).quota),
        };
      }),
    );
  }

  public async getProviderSyncStatus(
    userId: number,
    configurableProviderIds: readonly string[],
  ): Promise<{
    required: boolean;
    missingProviderIds: string[];
  }> {
    const storedProviders = await this.database
      .select({ provider_id: scopedConfiguration.target_id })
      .from(scopedConfiguration)
      .where(
        and(eq(scopedConfiguration.kind, "provider"), eq(scopedConfiguration.user_id, userId)),
      );
    const storedProviderIds = new Set(storedProviders.map(({ provider_id }) => provider_id));
    const missingProviderIds = configurableProviderIds.filter(
      (providerId) => !storedProviderIds.has(providerId),
    );

    return {
      required: missingProviderIds.length > 0,
      missingProviderIds,
    };
  }

  public async getProviderSettingsById(params: {
    providerSettingsId: string;
    providerId: string;
  }): Promise<{ id: string; user_id: number; provider_id: string; enabled: boolean } | null> {
    const row = await this.database
      .select({
        id: scopedConfiguration.id,
        user_id: requiredColumn(scopedConfiguration.user_id),
        provider_id: requiredColumn(scopedConfiguration.target_id),
        enabled: requiredColumn(scopedConfiguration.enabled),
      })
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "provider"),
          eq(scopedConfiguration.id, params.providerSettingsId),
          eq(scopedConfiguration.target_id, params.providerId),
        ),
      )
      .get();

    return row ?? null;
  }

  public async setProviderQuota(
    userId: number,
    providerId: string,
    quota: ProviderQuotaState | null,
  ): Promise<void> {
    const payload = quota
      ? sql`json_set(${scopedConfiguration.payload}, '$.quota', json(${JSON.stringify(quota)}))`
      : sql`json_remove(${scopedConfiguration.payload}, '$.quota')`;

    await this.database.batch([
      this.database.run(sql`INSERT INTO scoped_configuration (kind, id, user_id, target_id, enabled)
         SELECT 'provider', ${generateId()}, ${userId}, ${providerId}, ${isProviderPlatformEnabled(providerId, this.env) ? 1 : 0}
         WHERE NOT EXISTS (
           SELECT 1 FROM scoped_configuration WHERE kind = 'provider' AND user_id = ${userId} AND target_id = ${providerId}
         )`),
      this.database
        .update(scopedConfiguration)
        .set({ payload })
        .where(
          and(
            eq(scopedConfiguration.kind, "provider"),
            eq(scopedConfiguration.user_id, userId),
            eq(scopedConfiguration.target_id, providerId),
          ),
        ),
    ]);
  }

  public async listProviderQuotas(): Promise<
    { userId: number; providerId: string; quota: ProviderQuotaState }[]
  > {
    const rows = await this.database
      .select({
        user_id: requiredColumn(scopedConfiguration.user_id),
        provider_id: requiredColumn(scopedConfiguration.target_id),
        quota: sql<string>`json_extract(${scopedConfiguration.payload}, '$.quota')`,
      })
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "provider"),
          isNotNull(scopedConfiguration.user_id),
          sql`json_extract(${scopedConfiguration.payload}, '$.quota') IS NOT NULL`,
        ),
      );

    return rows.flatMap((row) => {
      const quota = parseProviderQuotaState(parseJsonColumn<unknown>(row.quota, null));

      return quota ? [{ userId: row.user_id, providerId: row.provider_id, quota }] : [];
    });
  }

  public async hasProviderApiKey(userId: number, providerId: string): Promise<boolean> {
    if (!userId || !providerId.trim()) {
      return false;
    }

    const result = await this.database
      .select({ api_key: scopedConfiguration.encrypted_value })
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "provider"),
          eq(scopedConfiguration.user_id, userId),
          eq(scopedConfiguration.target_id, providerId),
        ),
      )
      .get();

    return Boolean(result?.api_key);
  }
}
