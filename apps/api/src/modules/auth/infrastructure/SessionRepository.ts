import type { AuthSessionRecord, SessionStore } from "@ngriffin_uk/auth-core";
import { eq, and, exists, gt, sql } from "drizzle-orm";

import { AUTH_SESSION_TTL_MS } from "~/config/app";
import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  authenticationToken,
  session as sessionTable,
  user as userTable,
} from "~/infrastructure/database/schema";
import { currentTimestamp } from "~/infrastructure/database/sql";
import { userColumns } from "~/infrastructure/database/user-storage";
import type { User } from "~/types";

import { toAuthSessionRecord } from "./sessionRecord";

interface ConsumeNativeAuthCodeOptions {
  jti: string;
  sessionId: string;
  userId: number;
  expiresAt: Date;
}

export class SessionRepository extends BaseRepository implements SessionStore {
  public async create(record: AuthSessionRecord): Promise<void> {
    await this.database.insert(sessionTable).values({
      id: record.tokenHash,
      user_id: Number(record.userId),
      expires_at: record.expiresAt.toISOString(),
      jwt_token: null,
      jwt_expires_at: null,
    });
  }

  public async findByTokenHash(tokenHash: string): Promise<AuthSessionRecord | null> {
    const [record] = await this.database
      .select({
        id: sessionTable.id,
        userId: sessionTable.user_id,
        expiresAt: sessionTable.expires_at,
      })
      .from(sessionTable)
      .where(eq(sessionTable.id, tokenHash))
      .limit(1);

    if (!record) {
      return null;
    }

    return toAuthSessionRecord(record, AUTH_SESSION_TTL_MS);
  }

  public async findWithUserByTokenHash(
    tokenHash: string,
  ): Promise<{ session: AuthSessionRecord; user: User | null } | null> {
    const row = await this.database
      .select({
        session_user_id: sessionTable.user_id,
        session_expires_at: sessionTable.expires_at,
        user: userColumns,
      })
      .from(sessionTable)
      .leftJoin(userTable, eq(userTable.id, sessionTable.user_id))
      .where(eq(sessionTable.id, tokenHash))
      .limit(1)
      .get();

    if (!row) {
      return null;
    }

    const session = toAuthSessionRecord(
      { id: tokenHash, userId: row.session_user_id, expiresAt: row.session_expires_at },
      AUTH_SESSION_TTL_MS,
    );

    return { session, user: row.user };
  }

  public async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.database.delete(sessionTable).where(eq(sessionTable.id, tokenHash));
  }

  public async rotateByTokenHash(
    currentTokenHash: string,
    replacement: AuthSessionRecord,
  ): Promise<AuthSessionRecord | null> {
    const [, consumed] = await this.database.batch([
      this.database.run(sql`INSERT INTO session (
          id, user_id, expires_at, jwt_token, jwt_expires_at
        )
        SELECT ${replacement.tokenHash}, user_id, ${replacement.expiresAt.toISOString()}, NULL, NULL FROM session
        WHERE id = ${currentTokenHash} AND user_id = ${Number(replacement.userId)}
          AND datetime(expires_at) > datetime(${replacement.createdAt.toISOString()})`),
      this.database
        .delete(sessionTable)
        .where(
          and(
            eq(sessionTable.id, currentTokenHash),
            exists(
              this.database
                .select({ found: sql`1` })
                .from(sessionTable)
                .where(eq(sessionTable.id, replacement.tokenHash)),
            ),
          ),
        )
        .returning({
          id: sessionTable.id,
          userId: sessionTable.user_id,
          expiresAt: sessionTable.expires_at,
        }),
    ]);
    const record = consumed[0];

    return record ? toAuthSessionRecord(record, AUTH_SESSION_TTL_MS) : null;
  }

  public async touchByTokenHash(
    tokenHash: string,
    expiresAt: Date,
  ): Promise<AuthSessionRecord | null> {
    const record = await this.database
      .update(sessionTable)
      .set({ expires_at: sql`MAX(${sessionTable.expires_at}, ${expiresAt.toISOString()})` })
      .where(
        and(
          eq(sessionTable.id, tokenHash),
          sql`datetime(${sessionTable.expires_at}) > datetime(${new Date(expiresAt.getTime() - AUTH_SESSION_TTL_MS).toISOString()})`,
        ),
      )
      .returning({
        id: sessionTable.id,
        userId: sessionTable.user_id,
        expiresAt: sessionTable.expires_at,
      })
      .get();

    return record ? toAuthSessionRecord(record, AUTH_SESSION_TTL_MS) : null;
  }

  public async deleteByUserId(userId: string): Promise<void> {
    await this.database.delete(sessionTable).where(eq(sessionTable.user_id, Number(userId)));
  }

  public async deleteSession(sessionId: string): Promise<void> {
    await this.database.delete(sessionTable).where(eq(sessionTable.id, sessionId));
  }

  public async getSessionWithJwt(sessionId: string): Promise<{
    id: string;
    user_id: number;
    expires_at: string;
    jwt_token: string | null;
    jwt_expires_at: string | null;
  } | null> {
    return (
      (await this.database
        .select({
          id: sessionTable.id,
          user_id: sessionTable.user_id,
          expires_at: sessionTable.expires_at,
          jwt_token: sessionTable.jwt_token,
          jwt_expires_at: sessionTable.jwt_expires_at,
        })
        .from(sessionTable)
        .where(
          and(eq(sessionTable.id, sessionId), gt(sessionTable.expires_at, sql`datetime('now')`)),
        )
        .get()) ?? null
    );
  }

  public async updateSessionJwt(
    sessionId: string,
    jwtToken: string,
    jwtExpiresAt: Date,
  ): Promise<void> {
    await this.database
      .update(sessionTable)
      .set({ jwt_token: jwtToken, jwt_expires_at: jwtExpiresAt.toISOString() })
      .where(eq(sessionTable.id, sessionId));
  }

  public async createSession(
    sessionId: string,
    userId: number,
    expiresAt: Date,
    jwtToken?: string,
    jwtExpiresAt?: Date,
  ): Promise<void> {
    await this.database.insert(sessionTable).values({
      id: sessionId,
      user_id: userId,
      expires_at: expiresAt.toISOString(),
      jwt_token: jwtToken ?? null,
      jwt_expires_at: jwtExpiresAt?.toISOString() ?? null,
    });
  }

  public async consumeNativeAuthCode({
    jti,
    sessionId,
    userId,
    expiresAt,
  }: ConsumeNativeAuthCodeOptions): Promise<boolean> {
    await this.database
      .delete(authenticationToken)
      .where(
        and(
          eq(authenticationToken.purpose, "native_exchange"),
          sql`datetime(${authenticationToken.expires_at}) <= datetime('now')`,
        ),
      );

    const result = await this.database
      .insert(authenticationToken)
      .values({
        purpose: "native_exchange",
        token_hash: jti,
        session_id: sessionId,
        user_id: userId,
        expires_at: expiresAt.toISOString(),
        consumed_at: currentTimestamp,
      })
      .onConflictDoNothing();

    return (result.meta.changes ?? 0) > 0;
  }
}
