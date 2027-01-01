import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { DeviceCredentialScope } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { and, desc, eq, getTableColumns, ne } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  scopedConfiguration,
  user as userTable,
  userCredential,
} from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";
import type { User } from "~/types";

const usercredential_scopeDeviceCredentialScopenullColumns = {
  ...getTableColumns(userTable),
  updated_at: requiredColumn(userTable.updated_at),
  message_count: requiredColumn(userTable.message_count),
};

const logger = getLogger({ prefix: "repositories/ApiKeyRepository" });

export interface ApiKeyMetadata {
  id: string;
  name: string;
  created_at: string;
}

export interface ApiKeyPrincipal {
  user: User;
  scope: DeviceCredentialScope;
}

export class ApiKeyRepository extends BaseRepository {
  private async getUserPublicKey(userId: number): Promise<CryptoKey> {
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
      logger.error("Failed to parse public key", { error: "" });
      throw new AssistantError("Failed to parse public key", ErrorType.INTERNAL_ERROR);
    }

    try {
      return await crypto.subtle.importKey(
        "jwk",
        publicKeyJwk,
        {
          name: "RSA-OAEP",
          hash: "SHA-256",
        },
        false,
        ["encrypt"],
      );
    } catch (error) {
      logger.error("Error importing public key:", { error });
      throw new AssistantError("Failed to import user public key", ErrorType.INTERNAL_ERROR);
    }
  }

  private async encryptApiKey(apiKey: string, publicKey: CryptoKey): Promise<string> {
    try {
      const encryptedData = await crypto.subtle.encrypt(
        {
          name: "RSA-OAEP",
        },
        publicKey,
        new TextEncoder().encode(apiKey),
      );

      return bufferToBase64(new Uint8Array(encryptedData));
    } catch (error) {
      logger.error("Error encrypting API key:", { error });
      throw new AssistantError("Failed to encrypt API key", ErrorType.INTERNAL_ERROR);
    }
  }

  private async hashApiKey(apiKey: string): Promise<string> {
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(apiKey);
      const hashBuffer = await crypto.subtle.digest("SHA-256", data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

      return hashHex;
    } catch (error) {
      logger.error("Error hashing API key:", { error });
      throw new AssistantError("Failed to hash API key", ErrorType.INTERNAL_ERROR);
    }
  }

  private generateNewApiKey(): string {
    const randomBytes = crypto.getRandomValues(new Uint8Array(32));
    const key = bufferToBase64(randomBytes);

    return `ak_${key}`;
  }

  public async createApiKey(
    userId: number,
    name?: string,
    scope: DeviceCredentialScope = "full",
  ): Promise<{ plaintextKey: string; metadata: ApiKeyMetadata }> {
    if (!userId) {
      throw new AssistantError("User ID is required", ErrorType.PARAMS_ERROR);
    }

    const plaintextKey = this.generateNewApiKey();
    const hashedKey = await this.hashApiKey(plaintextKey);
    const publicKey = await this.getUserPublicKey(userId);
    const encryptedKey = await this.encryptApiKey(plaintextKey, publicKey);

    const apiKeyId = generateId();
    const keyName = name || `API Key ${new Date().toISOString()}`;

    try {
      const metadataRow = await this.database
        .insert(userCredential)
        .values({
          kind: "api_key",
          public_id: apiKeyId,
          user_id: userId,
          name: keyName,
          encrypted_value: encryptedKey,
          token_hash: hashedKey,
          scope,
        })
        .returning({
          id: requiredColumn(userCredential.public_id),
          name: requiredColumn(userCredential.name),
          created_at: userCredential.created_at,
        })
        .get();

      if (!metadataRow) {
        throw new AssistantError("Failed to create API key in database", ErrorType.INTERNAL_ERROR);
      }

      const metadata: ApiKeyMetadata = {
        id: metadataRow.id,
        name: metadataRow.name,
        created_at: metadataRow.created_at,
      };

      return { plaintextKey, metadata };
    } catch (error: any) {
      if (error.message?.includes("UNIQUE constraint failed: user_credential.token_hash")) {
        logger.error("API Key hash collision (rare):", { error });
        throw new AssistantError(
          "Failed to create API key due to a hash collision. Please try again.",
          ErrorType.INTERNAL_ERROR,
        );
      }

      logger.error("Error inserting API key:", { error });
      throw new AssistantError("Failed to create API key in database", ErrorType.INTERNAL_ERROR);
    }
  }

  public async getUserApiKeys(userId: number): Promise<ApiKeyMetadata[]> {
    if (!userId) {
      throw new AssistantError("User ID is required", ErrorType.PARAMS_ERROR);
    }

    try {
      const results = await this.database
        .select({
          id: requiredColumn(userCredential.public_id),
          name: requiredColumn(userCredential.name),
          created_at: userCredential.created_at,
        })
        .from(userCredential)
        .where(and(eq(userCredential.kind, "api_key"), eq(userCredential.user_id, userId)))
        .orderBy(desc(userCredential.created_at));

      return results;
    } catch (error) {
      logger.error("Error retrieving API keys:", { error });
      throw new AssistantError("Failed to retrieve API keys", ErrorType.INTERNAL_ERROR);
    }
  }

  public async deleteApiKey(userId: number, apiKeyId: string): Promise<void> {
    if (!userId || !apiKeyId) {
      throw new AssistantError("User ID and API Key ID are required", ErrorType.PARAMS_ERROR);
    }

    try {
      const result = await this.database
        .delete(userCredential)
        .where(
          and(
            eq(userCredential.kind, "api_key"),
            eq(userCredential.public_id, apiKeyId),
            eq(userCredential.user_id, userId),
          ),
        );

      if (!result) {
        throw new AssistantError("API key not found", ErrorType.NOT_FOUND);
      }
    } catch (error) {
      logger.error("Error deleting API key:", { error });
      throw new AssistantError("Failed to delete API key", ErrorType.INTERNAL_ERROR);
    }
  }

  public async deleteApiKeysForScope(userId: number, scope: DeviceCredentialScope): Promise<void> {
    await this.database
      .delete(userCredential)
      .where(
        and(
          eq(userCredential.kind, "api_key"),
          eq(userCredential.user_id, userId),
          eq(userCredential.scope, scope),
        ),
      );
  }

  public async deleteOtherApiKeysForScope(
    userId: number,
    scope: DeviceCredentialScope,
    keepApiKeyId: string,
  ): Promise<void> {
    await this.database
      .delete(userCredential)
      .where(
        and(
          eq(userCredential.kind, "api_key"),
          eq(userCredential.user_id, userId),
          eq(userCredential.scope, scope),
          ne(userCredential.public_id, keepApiKeyId),
        ),
      );
  }

  public async findApiKeyPrincipal(apiKey: string): Promise<ApiKeyPrincipal | null> {
    if (!apiKey) {
      return null;
    }

    try {
      const hashedKey = await this.hashApiKey(apiKey);
      const user = await this.database
        .select({
          ...usercredential_scopeDeviceCredentialScopenullColumns,
          credential_scope: userCredential.scope,
        })
        .from(userCredential)
        .innerJoin(userTable, eq(userTable.id, userCredential.user_id))
        .where(and(eq(userCredential.kind, "api_key"), eq(userCredential.token_hash, hashedKey)))
        .get();

      if (!user) {
        return null;
      }

      const { credential_scope, ...rest } = user;

      return { user: rest, scope: credential_scope ?? "full" };
    } catch (error) {
      logger.error("Error finding user by API key hash:", { error });

      return null;
    }
  }
}
