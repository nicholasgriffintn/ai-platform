import type { CreditDeltas } from "@ngriffin_uk/polychat-ai-billing";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { AgeCheckResult } from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, eq, getTableColumns, isNull, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { anonymousUser } from "~/infrastructure/database/schema";
import { excluded, keepValue, requiredColumn } from "~/infrastructure/database/sql";
import type { AnonymousUser } from "~/types";

const anonymousUserColumns = {
  ...getTableColumns(anonymousUser),
  user_agent: requiredColumn(anonymousUser.user_agent),
  updated_at: requiredColumn(anonymousUser.updated_at),
  last_active_at: requiredColumn(anonymousUser.last_active_at),
  captcha_verified: requiredColumn(anonymousUser.captcha_verified),
};

const logger = getLogger({ prefix: "repositories/AnonymousUserRepository" });

export class AnonymousUserRepository extends BaseRepository {
  private async hashIpAddress(ipAddress: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(ipAddress);

    const hashBuffer = await crypto.subtle.digest("SHA-256", data);

    const hashArray = Array.from(new Uint8Array(hashBuffer));

    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  public async getAnonymousUserById(id: string): Promise<AnonymousUser | null> {
    return (
      (await this.database
        .select(anonymousUserColumns)
        .from(anonymousUser)
        .where(eq(anonymousUser.id, id))
        .get()) ?? null
    );
  }

  public async getAnonymousUserByIp(ipAddress: string): Promise<AnonymousUser | null> {
    const hashedIp = await this.hashIpAddress(ipAddress);

    return (
      (await this.database
        .select(anonymousUserColumns)
        .from(anonymousUser)
        .where(eq(anonymousUser.ip_address, hashedIp))
        .get()) ?? null
    );
  }

  public async createOrUpdateAnonymousUser(
    ipAddress: string,
    userAgent?: string,
    id?: string,
  ): Promise<AnonymousUser | null> {
    const userId = id || generateId();
    const now = new Date().toISOString();
    const hashedIp = await this.hashIpAddress(ipAddress);

    const existingUser = await this.getAnonymousUserById(userId);

    if (existingUser) {
      return this.updateAnonymousUser(userId, {
        ip_address: hashedIp,
        user_agent: userAgent,
        last_active_at: now,
      });
    }

    return (
      (await this.database
        .insert(anonymousUser)
        .values({
          id: userId,
          ip_address: hashedIp,
          user_agent: userAgent || null,
          created_at: now,
          updated_at: now,
          last_active_at: now,
        })
        .returning(anonymousUserColumns)
        .get()) ?? null
    );
  }

  public async updateAnonymousUser(
    id: string,
    userData: Partial<AnonymousUser>,
  ): Promise<AnonymousUser | null> {
    if (!id) {
      return null;
    }

    const changes: Partial<AnonymousUser> = Object.fromEntries(
      Object.entries(userData).filter(
        ([key, value]) => key !== "id" && value !== undefined && value !== null,
      ),
    );

    if (!hasDefinedValue(changes)) {
      return null;
    }

    await this.database.update(anonymousUser).set(changes).where(eq(anonymousUser.id, id));

    return this.getAnonymousUserById(id);
  }

  public async recordAgeCheck(id: string, result: AgeCheckResult): Promise<AnonymousUser | null> {
    await this.database
      .update(anonymousUser)
      .set({
        age_check: result,
        age_checked_at: new Date().toISOString(),
        updated_at: keepValue(anonymousUser.updated_at),
      })
      .where(and(eq(anonymousUser.id, id), isNull(anonymousUser.age_check)));

    return this.getAnonymousUserById(id);
  }

  public async getOrCreateAnonymousUser(
    ipAddress: string,
    userAgent?: string,
  ): Promise<AnonymousUser | null> {
    try {
      const hashedIp = await this.hashIpAddress(ipAddress);
      const deterministicId = hashedIp.substring(0, 36);
      const now = new Date().toISOString();

      return (
        (await this.database
          .insert(anonymousUser)
          .values({
            id: deterministicId,
            ip_address: hashedIp,
            user_agent: userAgent || null,
            created_at: now,
            updated_at: now,
            last_active_at: now,
          })
          .onConflictDoUpdate({
            target: anonymousUser.id,
            set: {
              ip_address: excluded(anonymousUser.ip_address),
              user_agent: sql`COALESCE(${excluded(anonymousUser.user_agent)}, ${anonymousUser.user_agent})`,
              updated_at: excluded(anonymousUser.updated_at),
              last_active_at: excluded(anonymousUser.last_active_at),
            },
          })
          .returning(anonymousUserColumns)
          .get()) ?? null
      );
    } catch (error) {
      logger.error("Error in getOrCreateAnonymousUser:", {
        error_message: error instanceof Error ? error.message : "Unknown error",
      });
      throw error;
    }
  }

  public async getCreditSpend(
    id: string,
    period: string,
  ): Promise<{ spentCreditMicros: number; reservedCreditMicros: number } | null> {
    const row = await this.database
      .select({
        credit_period: anonymousUser.credit_period,
        spent_credit_micros: anonymousUser.spent_credit_micros,
        reserved_credit_micros: anonymousUser.reserved_credit_micros,
      })
      .from(anonymousUser)
      .where(eq(anonymousUser.id, id))
      .get();

    if (!row) {
      return null;
    }

    if (row.credit_period !== period) {
      return { spentCreditMicros: 0, reservedCreditMicros: 0 };
    }

    return {
      spentCreditMicros: row.spent_credit_micros ?? 0,
      reservedCreditMicros: row.reserved_credit_micros ?? 0,
    };
  }

  public async applyCreditDeltas(id: string, period: string, deltas: CreditDeltas): Promise<void> {
    const spent = Math.round(deltas.spent_credit_micros ?? 0);
    const reserved = Math.round(deltas.reserved_credit_micros ?? 0);

    if (!Number.isFinite(spent) || !Number.isFinite(reserved)) {
      throw new AssistantError("Non-finite anonymous credit delta", ErrorType.PARAMS_ERROR);
    }

    if (spent === 0 && reserved === 0) {
      return;
    }

    await this.database
      .update(anonymousUser)
      .set({
        spent_credit_micros: sql`MAX(0, CASE WHEN ${anonymousUser.credit_period} = ${period}
          THEN COALESCE(${anonymousUser.spent_credit_micros}, 0) ELSE 0 END + ${spent})`,
        reserved_credit_micros: sql`MAX(0, CASE WHEN ${anonymousUser.credit_period} = ${period}
          THEN COALESCE(${anonymousUser.reserved_credit_micros}, 0) ELSE 0 END + ${reserved})`,
        credit_period: period,
        last_active_at: sql`datetime('now')`,
      })
      .where(eq(anonymousUser.id, id));
  }
}
