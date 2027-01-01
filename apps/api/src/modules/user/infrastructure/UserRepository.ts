import type { AgeCheckResult } from "@ngriffin_uk/polychat-schemas";
import { hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { and, eq, gt, isNull, sql, type SQL } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { session, user, userCredential } from "~/infrastructure/database/schema";
import { keepValue } from "~/infrastructure/database/sql";
import { userColumns } from "~/infrastructure/database/user-storage";
import type { User } from "~/types";

export type UserChanges = Partial<Omit<typeof user.$inferInsert, "id">>;

export interface NewUser {
  email: string;
  username?: string | null;
  name?: string | null;
  avatar_url?: string | null;
  company?: string | null;
  location?: string | null;
  bio?: string | null;
  twitter_username?: string | null;
  site?: string | null;
}

export type CumulativeUsageCounter = "message_count";

export type UsageCounterIncrements = Partial<Record<CumulativeUsageCounter, number>>;

const CUMULATIVE_USAGE_COUNTERS: readonly CumulativeUsageCounter[] = ["message_count"];

export class UserRepository extends BaseRepository {
  public async getUserByOauthAccount(
    providerId: string,
    providerUserId: string,
  ): Promise<User | null> {
    const result = await this.database
      .select(userColumns)
      .from(user)
      .innerJoin(
        userCredential,
        and(eq(user.id, userCredential.user_id), eq(userCredential.kind, "oauth")),
      )
      .where(
        and(
          eq(userCredential.provider, providerId),
          eq(userCredential.external_id, providerUserId),
        ),
      )
      .get();

    return result ?? null;
  }

  public async getUserByGithubId(githubId: string): Promise<User | null> {
    return this.getUserByOauthAccount("github", githubId);
  }

  public async getUserBySessionId(sessionId: string): Promise<User | null> {
    const result = await this.database
      .select(userColumns)
      .from(user)
      .innerJoin(session, eq(user.id, session.user_id))
      .where(and(eq(session.id, sessionId), gt(session.expires_at, sql`datetime('now')`)))
      .get();

    return result ?? null;
  }

  public async getUserById(userId: number): Promise<User | null> {
    return (
      (await this.database.select(userColumns).from(user).where(eq(user.id, userId)).get()) ?? null
    );
  }

  public async getUserByEmail(email: string): Promise<User | null> {
    return (
      (await this.database.select(userColumns).from(user).where(eq(user.email, email)).get()) ??
      null
    );
  }

  public async updateUser(userId: number, changes: UserChanges): Promise<void> {
    if (!hasDefinedValue(changes)) {
      return;
    }

    await this.database.update(user).set(changes).where(eq(user.id, userId));
  }

  public async recordAgeCheck(userId: number, result: AgeCheckResult): Promise<User | null> {
    await this.database
      .update(user)
      .set({
        age_check: result,
        age_checked_at: new Date().toISOString(),
        updated_at: keepValue(user.updated_at),
      })
      .where(and(eq(user.id, userId), isNull(user.age_check)));

    return this.getUserById(userId);
  }

  public async incrementUsageCounters(
    userId: number,
    increments: UsageCounterIncrements,
    occurredAt: Date = new Date(),
  ): Promise<User | null> {
    const changes: Partial<Record<CumulativeUsageCounter, SQL>> = {};

    for (const counter of CUMULATIVE_USAGE_COUNTERS) {
      const amount = increments[counter];

      if (amount) {
        changes[counter] = sql`COALESCE(${user[counter]}, 0) + ${amount}`;
      }
    }

    if (!hasDefinedValue(changes)) {
      return this.getUserById(userId);
    }

    const updated = await this.database
      .update(user)
      .set({ ...changes, last_active_at: occurredAt.toISOString() })
      .where(eq(user.id, userId))
      .returning(userColumns)
      .get();

    return updated ?? null;
  }

  public async createUser(userData: NewUser): Promise<User | null> {
    const result = await this.database
      .insert(user)
      .values({
        name: userData.name || null,
        avatar_url: userData.avatar_url || null,
        email: userData.email,
        github_username: userData.username || null,
        company: userData.company || null,
        location: userData.location || null,
        bio: userData.bio || null,
        twitter_username: userData.twitter_username || null,
        site: userData.site || null,
        created_at: sql`datetime('now')`,
        updated_at: sql`datetime('now')`,
      })
      .returning(userColumns)
      .get();

    return result ?? null;
  }

  public async updateUserWithGithubData(userId: number, userData: NewUser): Promise<void> {
    await this.database
      .update(user)
      .set({
        github_username: userData.username,
        name: sql`COALESCE(${userData.name || null}, ${user.name})`,
        avatar_url: sql`COALESCE(${userData.avatar_url || null}, ${user.avatar_url})`,
        company: sql`COALESCE(${userData.company || null}, ${user.company})`,
        location: sql`COALESCE(${userData.location || null}, ${user.location})`,
        bio: sql`COALESCE(${userData.bio || null}, ${user.bio})`,
        twitter_username: sql`COALESCE(${userData.twitter_username || null}, ${user.twitter_username})`,
        site: sql`COALESCE(${userData.site || null}, ${user.site})`,
      })
      .where(eq(user.id, userId));
  }

  public async createOauthAccount(
    userId: number,
    providerId: string,
    providerUserId: string,
  ): Promise<void> {
    await this.database.insert(userCredential).values({
      kind: "oauth",
      provider: providerId,
      external_id: providerUserId,
      user_id: userId,
    });
  }

  public async getUserByStripeCustomerId(customerId: string): Promise<User | null> {
    return (
      (await this.database
        .select(userColumns)
        .from(user)
        .where(eq(user.stripe_customer_id, customerId))
        .get()) ?? null
    );
  }

  public async createOrUpdateGithubUser(userData: {
    githubId: string;
    username: string;
    email: string;
    name?: string;
    avatar_url?: string;
    company?: string;
    location?: string;
    bio?: string;
    twitter_username?: string;
    site?: string;
  }): Promise<{ user: User; created: boolean }> {
    const existingUser = await this.getUserByGithubId(userData.githubId);

    if (existingUser) {
      await this.updateUser(existingUser.id, {
        name: userData.name || null,
        avatar_url: userData.avatar_url || null,
        email: userData.email,
        github_username: userData.username,
        company: userData.company || null,
        location: userData.location || null,
        bio: userData.bio || null,
        twitter_username: userData.twitter_username || null,
        site: userData.site || null,
      });

      const updatedUser = await this.getUserById(existingUser.id);

      if (!updatedUser) {
        throw new Error("Failed to retrieve updated user");
      }

      return { user: updatedUser, created: false };
    }

    const userByEmail = await this.getUserByEmail(userData.email);

    if (userByEmail) {
      await this.createOauthAccount(userByEmail.id, "github", userData.githubId);

      await this.updateUserWithGithubData(userByEmail.id, userData);

      const updatedUser = await this.getUserById(userByEmail.id);

      if (!updatedUser) {
        throw new Error("Failed to retrieve updated user");
      }

      return { user: updatedUser, created: false };
    }

    const result = await this.createUser(userData);

    if (!result) {
      throw new Error("Failed to create user");
    }

    await this.createOauthAccount(result.id, "github", userData.githubId);

    const newUser = await this.getUserById(result.id);

    if (!newUser) {
      throw new Error("Failed to retrieve created user");
    }

    return { user: newUser, created: true };
  }
}
